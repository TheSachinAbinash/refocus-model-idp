from datetime import datetime, timezone
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


Identifier = Annotated[str, Field(pattern=r'^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$')]
Version = Annotated[str, Field(min_length=1, max_length=96)]
Milliseconds = Annotated[int, Field(strict=True, ge=0, le=2**63 - 1)]
Observation = Literal['detected', 'not_detected', 'uncertain', 'unable_to_assess', 'not_requested']
CaptureStatus = Literal['ok', 'unavailable', 'failed', 'unusable', 'not_requested']
Role = Literal['patient', 'caregiver', 'clinician']


class Contract(BaseModel):
    model_config = ConfigDict(extra='forbid', allow_inf_nan=False)

    @field_validator('schema_version', mode='before', check_fields=False)
    @classmethod
    def strict_schema_version(cls, value):
        if type(value) is not int or value != 1:
            raise ValueError('schema_version must be the integer 1')
        return value


class ModalityResult(Contract):
    capture_status: CaptureStatus
    observation: Observation
    score: float | None = Field(ge=0, le=1)
    quality_flags: list[Version] = Field(max_length=16)
    model_version: Version | None
    preprocessing_version: Version | None
    window_start_uptime_ms: Milliseconds | None
    window_end_uptime_ms: Milliseconds | None
    inference_ms: Milliseconds | None
    error_code: Version | None

    @model_validator(mode='after')
    def coherent_result(self):
        start, end = self.window_start_uptime_ms, self.window_end_uptime_ms
        if (start is None) != (end is None) or (start is not None and end < start):
            raise ValueError('Capture window must have both endpoints in chronological order')
        if self.capture_status == 'ok':
            if self.observation not in ('detected', 'not_detected', 'uncertain'):
                raise ValueError('Usable input must have a model observation')
            if any(x is None for x in (self.score, self.inference_ms, start, self.model_version, self.preprocessing_version)):
                raise ValueError('Model observations require score, timing and version metadata')
            if self.error_code is not None:
                raise ValueError('Successful model observation cannot include an error')
        else:
            expected = 'not_requested' if self.capture_status == 'not_requested' else 'unable_to_assess'
            if self.observation != expected or self.score is not None or self.inference_ms is not None:
                raise ValueError('Unprocessed input must have the appropriate state and null model outputs')
            if self.capture_status in ('unavailable', 'failed', 'unusable') and self.error_code is None:
                raise ValueError('Unavailable or unsuitable input requires an error/quality reason')
        return self


class DeviceCheck(Contract):
    schema_version: Literal[1]
    device_id: Identifier
    boot_id: Identifier
    check_id: Identifier
    command_id: Identifier | None
    origin: Literal['button', 'app']
    firmware_version: Version
    policy_version: Version
    clock_status: Literal['synced', 'unsynced']
    captured_at_utc: datetime | None
    started_uptime_ms: Milliseconds
    completed_uptime_ms: Milliseconds
    total_latency_ms: Milliseconds
    vision: ModalityResult
    audio: ModalityResult

    @model_validator(mode='after')
    def coherent_check(self):
        if self.completed_uptime_ms < self.started_uptime_ms:
            raise ValueError('Check end must follow activation')
        if self.total_latency_ms != self.completed_uptime_ms - self.started_uptime_ms:
            raise ValueError('Total latency must match activation-to-feedback interval')
        if (self.origin == 'app') != (self.command_id is not None):
            raise ValueError('Only app-origin checks require a command_id')
        if self.clock_status == 'unsynced' and self.captured_at_utc is not None:
            raise ValueError('Unsynchronized device must not claim a wall-clock capture time')
        if self.clock_status == 'synced':
            if self.captured_at_utc is None or self.captured_at_utc.utcoffset() is None:
                raise ValueError('Synchronized capture time requires an explicit timezone')
            self.captured_at_utc = self.captured_at_utc.astimezone(timezone.utc)
        for result in (self.vision, self.audio):
            if result.window_start_uptime_ms is not None:
                if not self.started_uptime_ms <= result.window_start_uptime_ms <= result.window_end_uptime_ms <= self.completed_uptime_ms:
                    raise ValueError('Modality capture must fall within the check interval')
        return self


class SensorAvailability(Contract):
    vision: Literal['available', 'unavailable', 'failed']
    audio: Literal['available', 'unavailable', 'failed']


class Heartbeat(Contract):
    schema_version: Literal[1]
    device_id: Identifier
    boot_id: Identifier
    firmware_version: Version
    uptime_ms: Milliseconds
    busy: bool = Field(strict=True)
    sensors: SensorAvailability
    queued_results: int = Field(strict=True, ge=0, le=65535)
    dropped_results: int = Field(strict=True, ge=0, le=2**63 - 1)


class Login(Contract):
    username: str = Field(min_length=1, max_length=128)
    password: str = Field(min_length=1, max_length=256)


class NoteCreate(Contract):
    request_id: Identifier
    text: str = Field(min_length=1, max_length=2000)
    check_record_id: int | None = Field(default=None, strict=True, ge=1)

    @field_validator('text', mode='before')
    @classmethod
    def trim_text(cls, value):
        return value.strip() if isinstance(value, str) else value


class SupportCreate(NoteCreate):
    request_type: Literal['check_in', 'special_request'] = 'check_in'
    urgent: bool = Field(default=False, strict=True)


class CommandCreate(Contract):
    request_id: Identifier
    device_id: Identifier


class CommandAck(Contract):
    schema_version: Literal[1]
    boot_id: Identifier
    status: Literal['accepted', 'rejected', 'failed']
    reason_code: Version | None = None

    @model_validator(mode='after')
    def reason_matches_state(self):
        if (self.status == 'accepted') != (self.reason_code is None):
            raise ValueError('Accepted commands have no reason; rejected/failed commands need a reason')
        return self


class RemoteCommand(Contract):
    schema_version: Literal[1]
    command_id: Identifier
    type: Literal['check']
    modalities: tuple[Literal['vision'], Literal['audio']]
    expires_in_ms: int = Field(strict=True, ge=1, le=30000)
