from contextlib import asynccontextmanager
import json
import threading
import time
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi.staticfiles import StaticFiles

from .config import Settings
from .database import Database, check_response, iso_time
from .models import DeviceCheck, Heartbeat, Login
from .security import hash_password, new_token, verify_password
from .workflows import filters, register_workflows
from .care_management import register_care_management
from .scheduling import register_scheduling
from .device_logs import register_device_logs


bearer = HTTPBearer(auto_error=False)
Credentials = Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]


def create_app(settings: Settings | None = None, clock=time.time):
    settings = settings or Settings.from_env()
    database = Database(settings.database_path)

    @asynccontextmanager
    async def lifespan(app):
        database.initialize()
        yield

    app = FastAPI(title='ReFocus API', version='0.3.0', lifespan=lifespan)
    app.state.database = database
    app.add_middleware(CORSMiddleware, allow_origins=list(settings.cors_origins),
                       allow_methods=['GET', 'POST'], allow_headers=['Authorization', 'Content-Type'])
    dummy_password = hash_password(new_token())
    login_failures: dict[str, list[float]] = {}
    login_lock = threading.Lock()

    def token_from(credentials):
        if credentials is None or credentials.scheme.lower() != 'bearer':
            raise HTTPException(401, 'Authentication required', headers={'WWW-Authenticate': 'Bearer'})
        return credentials.credentials

    def current_user(credentials: Credentials):
        user = database.user_for_token(token_from(credentials), clock())
        if user is None:
            raise HTTPException(401, 'Invalid or expired session', headers={'WWW-Authenticate': 'Bearer'})
        return user

    def current_device(credentials: Credentials):
        device = database.device_for_token(token_from(credentials))
        if device is None:
            raise HTTPException(401, 'Invalid device credential', headers={'WWW-Authenticate': 'Bearer'})
        return device

    def require_patient(user, patient_id):
        if not database.can_view(user, patient_id):
            raise HTTPException(404, 'Patient not found')

    def public_user(user):
        return {key: user[key] for key in ('id', 'username', 'name', 'role')}

    @app.get('/health')
    def health():
        with database.connect() as con:
            con.execute('SELECT 1')
        return {'status': 'ok', 'version': app.version}

    @app.post('/api/v1/auth/login')
    def login(body: Login, request: Request):
        now = clock()
        client = request.client.host if request.client else 'unknown'
        with login_lock:
            for key in list(login_failures):
                login_failures[key] = [t for t in login_failures[key] if now - t < 60]
                if not login_failures[key]:
                    del login_failures[key]
            if len(login_failures.get(client, [])) >= 5:
                raise HTTPException(429, 'Too many failed logins; try again shortly', headers={'Retry-After': '60'})
        user = database.user_by_name(body.username.strip().lower())
        valid = verify_password(body.password, user['password_hash'] if user else dummy_password)
        if user is None or not valid:
            with login_lock:
                login_failures.setdefault(client, []).append(now)
            raise HTTPException(401, 'Invalid username or password')
        token = new_token()
        database.create_session(user['id'], token, now + settings.session_ttl_seconds, now)
        return {'access_token': token, 'token_type': 'bearer',
                'expires_in': settings.session_ttl_seconds, 'user': public_user(user)}

    @app.get('/api/v1/auth/me')
    def me(user=Depends(current_user)):
        return public_user(user)

    @app.post('/api/v1/auth/logout', status_code=204)
    def logout(credentials: Credentials, user=Depends(current_user)):
        database.logout(token_from(credentials))
        return Response(status_code=204)

    @app.post('/api/v1/device/heartbeat')
    def heartbeat(body: Heartbeat, device=Depends(current_device)):
        if body.device_id != device['id']:
            raise HTTPException(403, 'Device identity does not match credential')
        now = clock()
        database.heartbeat(device, body.model_dump(mode='json'), now)
        return {'device_id': device['id'], 'received_at': iso_time(now),
                'data_source': 'fixture' if device['is_fixture'] else 'hardware'}

    @app.post('/api/v1/device/checks', status_code=201)
    def complete_check(body: DeviceCheck, response: Response, device=Depends(current_device)):
        if body.device_id != device['id']:
            raise HTTPException(403, 'Device identity does not match credential')
        outcome, row = database.ingest(device, body.model_dump(mode='json'), clock())
        if outcome == 'command_invalid':
            raise HTTPException(409, 'Completion needs an accepted command for this device and boot')
        if outcome == 'conflict':
            raise HTTPException(409, 'Check identity already exists with different content')
        response.status_code = 201 if outcome == 'created' else 200
        return {'status': 'stored' if outcome == 'created' else 'duplicate', 'record': check_response(row)}

    @app.get('/api/v1/patients')
    def patients(user=Depends(current_user)):
        return {'items': [dict(row) for row in database.patients_for(user)]}

    @app.get('/api/v1/patients/{patient_id}/checks')
    def history(patient_id: str, limit: Annotated[int, Query(ge=1, le=100)] = 20,
                before_id: Annotated[int | None, Query(ge=1)] = None, criteria=Depends(filters), user=Depends(current_user)):
        require_patient(user, patient_id)
        rows = database.list_checks(patient_id, limit, before_id, criteria)
        return {'items': [check_response(r) for r in rows[:limit]],
                'next_before_id': rows[limit - 1]['id'] if len(rows) > limit else None}

    @app.get('/api/v1/checks/{record_id}')
    def check(record_id: int, user=Depends(current_user)):
        row = database.check_by_id(record_id)
        if row is None:
            raise HTTPException(404, 'Check not found')
        require_patient(user, row['patient_id'])
        return check_response(row)

    @app.get('/api/v1/patients/{patient_id}/devices')
    def devices(patient_id: str, user=Depends(current_user)):
        require_patient(user, patient_id)
        now = clock()
        items = []
        for row in database.devices_for_patient(patient_id):
            last_seen = row['heartbeat_received_at']
            items.append({'device_id': row['id'], 'data_source': 'fixture' if row['is_fixture'] else 'hardware',
                          'connection_status': 'never_seen' if last_seen is None else ('online' if 0 <= now - last_seen <= settings.heartbeat_timeout_seconds else 'stale'),
                          'last_seen_at': iso_time(last_seen) if last_seen is not None else None,
                          'heartbeat': json.loads(row['heartbeat_json']) if row['heartbeat_json'] else None})
        return {'items': items}

    register_workflows(app, database, current_user, current_device, require_patient, settings, clock)
    register_care_management(app, database, current_user, require_patient, clock)
    register_scheduling(app, database, current_user, require_patient, clock)
    register_device_logs(app, database, current_user, current_device, require_patient, clock)
    if settings.web_directory is not None:
        app.mount('/', StaticFiles(directory=settings.web_directory, html=True), name='web')
    return app
