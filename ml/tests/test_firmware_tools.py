import copy
import json
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from ml import firmware_verify as verify
from ml.firmware_bundle import validate_source, build_bundle


class FirmwareComparisonTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.bundle = self.root/'bundle'
        self.bundle.mkdir()
        self.report_path = self.root/'report.json'
        (self.bundle/'model.tflite').write_bytes(b'unit-test-model-not-inference')
        self.digest = verify.sha256(self.bundle/'model.tflite')
        self.contract = {'model_sha256':self.digest,'model_version':'test',
                         'output':{'scale':1/256,'zero_point':-128},
                         'thresholds':{'uncertain_low':.35,'uncertain_high':.55}}
        verify.write_json(self.bundle/'contract.json',self.contract)
        (self.bundle/'native.bin').write_bytes(b'input')
        (self.bundle/'expected-int8.bin').write_bytes(struct.pack('3b',0,127,-128))
        (self.bundle/'expected-f32.bin').write_bytes(struct.pack('<2f',1,-2))
        self.manifest = {'schema_version':1,'bundle_id':'test-bundle',
            'models':{'speech':{'path':'model.tflite','contract':'contract.json','sha256':self.digest,
                                'version':'test','preprocessing_version':'test-dsp'}},
            'fixtures':[{'id':'speech/train-0','model':'speech','source_input':'native.bin','diagnostic_only':False,
                         'output_int8':[80,-80], 'compare_artifacts':{
                             'input-int8.bin':{'path':'expected-int8.bin','encoding':'int8'},
                             'normalized-logmel-f32le.bin':{'path':'expected-f32.bin','encoding':'float32le'}}}]}
        self.refresh_manifest()
        (self.root/'board-int8.bin').write_bytes((self.bundle/'expected-int8.bin').read_bytes())
        (self.root/'board-f32.bin').write_bytes((self.bundle/'expected-f32.bin').read_bytes())
        self.report = {'schema_version':1,'bundle_id':'test-bundle',
            'bundle_manifest_sha256':verify.sha256(self.bundle/'bundle-manifest.json'),
            'provenance':'desktop_diagnostic','results':[{'fixture_id':'speech/train-0','model_sha256':self.digest,
                'preprocessing_version':'test-dsp','output_int8':[80,-80],
                'artifacts':{'input-int8.bin':'board-int8.bin','normalized-logmel-f32le.bin':'board-f32.bin'}}]}

    def refresh_manifest(self):
        self.manifest['files'] = {p.name:{'sha256':verify.sha256(p),'bytes':p.stat().st_size}
                                  for p in self.bundle.iterdir() if p.name != 'bundle-manifest.json'}
        verify.write_json(self.bundle/'bundle-manifest.json',self.manifest)

    def compare(self,**options):
        verify.write_json(self.report_path,self.report)
        return verify.compare_report(self.bundle,self.report_path,**options)

    def test_complete_comparison_is_not_hardware_verification(self):
        result = self.compare()
        self.assertTrue(result['pass'])
        self.assertTrue(result['complete'])
        self.assertFalse(result['hardware_verified_by_this_tool'])

    def test_signed_int8_errors_and_wrong_feature_byte_length_fail(self):
        (self.root/'board-int8.bin').write_bytes(struct.pack('3b',0,127,127))
        result=self.compare()
        self.assertFalse(result['pass'])
        self.assertEqual(result['results'][0]['artifacts']['input-int8.bin']['max_absolute_lsb'],255)
        (self.root/'board-f32.bin').write_bytes(b'x')
        with self.assertRaisesRegex(ValueError,'byte length'):
            self.compare()

    def test_feature_tolerance_nan_and_output_domain(self):
        (self.root/'board-f32.bin').write_bytes(struct.pack('<2f',1.00005,-2))
        self.assertTrue(self.compare()['pass'])
        (self.root/'board-f32.bin').write_bytes(struct.pack('<2f',float('nan'),-2))
        with self.assertRaisesRegex(ValueError,'Non-finite'):
            self.compare()
        (self.root/'board-f32.bin').write_bytes((self.bundle/'expected-f32.bin').read_bytes())
        for bad in ([1,256],[True,0],[1],None):
            self.report['results'][0]['output_int8']=bad
            with self.assertRaisesRegex(ValueError,'signed INT8'):
                self.compare()

    def test_small_output_delta_cannot_hide_policy_change(self):
        self.manifest['fixtures'][0]['output_int8']=[0,12]
        self.refresh_manifest()
        self.report['bundle_manifest_sha256']=verify.sha256(self.bundle/'bundle-manifest.json')
        self.report['results'][0]['output_int8']=[0,13]
        result=self.compare(output_lsb=1)
        self.assertFalse(result['pass'])
        self.assertFalse(result['results'][0]['output']['policy_match'])

    def test_missing_duplicate_and_wrong_identity_reports_do_not_pass(self):
        original=copy.deepcopy(self.report)
        self.report['results']=[]
        self.assertFalse(self.compare()['complete'])
        self.report=copy.deepcopy(original)
        self.report['results']*=2
        with self.assertRaisesRegex(ValueError,'duplicate'):
            self.compare()
        self.report=copy.deepcopy(original)
        self.report['results'][0]['model_sha256']='other'
        with self.assertRaisesRegex(ValueError,'identity'):
            self.compare()
        self.report=copy.deepcopy(original)
        self.report['bundle_manifest_sha256']='other'
        with self.assertRaisesRegex(ValueError,'digest'):
            self.compare()

    def test_corrupt_bundle_unsafe_paths_and_unlisted_artifacts_fail(self):
        (self.bundle/'model.tflite').write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError,'checksum'):
            self.compare()
        for path in ('../secret','/absolute','C:/secret','sub\\secret','sub/../secret'):
            with self.assertRaises(ValueError):
                verify.inside(self.bundle,path)
        self.manifest['fixtures'][0]['source_input']='not-in-inventory.bin'
        self.refresh_manifest()
        # Restore the pinned model first, otherwise its identity correctly fails earlier.
        (self.bundle/'model.tflite').write_bytes(b'unit-test-model-not-inference')
        self.refresh_manifest()
        with self.assertRaisesRegex(ValueError,'inventory'):
            verify.verify_bundle(self.bundle)

    def test_hardware_metadata_and_diagnostic_only_semantics(self):
        self.report['provenance']='hardware_reported'
        with self.assertRaisesRegex(ValueError,'Hardware report'):
            self.compare()
        self.report['hardware']={'board':'test board','firmware_version':'test','inference_runtime':'test'}
        self.assertTrue(self.compare()['pass'])
        self.assertFalse(self.compare()['hardware_verified_by_this_tool'])
        self.manifest['fixtures'][0]['diagnostic_only']=True
        self.refresh_manifest()
        self.report['bundle_manifest_sha256']=verify.sha256(self.bundle/'bundle-manifest.json')
        with self.assertRaisesRegex(ValueError,'DSP-only'):
            self.compare()
        self.report['results'][0]['output_int8']=None
        self.assertTrue(self.compare()['pass'])

    def test_invalid_tolerances_and_json_duplicates_fail(self):
        for options in ({'input_lsb':-1},{'output_lsb':True},{'feature_atol':float('inf')}):
            with self.assertRaisesRegex(ValueError,'Tolerances'):
                self.compare(**options)
        self.report_path.write_text('{"a":1,"a":2}')
        with self.assertRaisesRegex(ValueError,'Duplicate'):
            verify.read_json(self.report_path)


class FrozenSourceTests(unittest.TestCase):
    def test_changed_header_threshold_and_test_lock_are_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory); (root/'export').mkdir()
            model=b'abc'; (root/'export/model.tflite').write_bytes(model)
            (root/'manifest.json').write_text('{}')
            digest=verify.sha256(root/'export/model.tflite')
            expected={'filename':'model.tflite','header':'model.h','bytes':3,'sha256':digest,
                'manifest_sha256':verify.sha256(root/'manifest.json'),'version':'test','preprocessing_version':'rgb',
                'input_shape':[1,96,96,3],'labels':['non_person','person'],
                'binary_threshold':.45,'uncertain_low':.35,'uncertain_high':.55}
            contract={'model_version':'test','model_sha256':digest,'preprocessing':{'version':'rgb'},
                'input':{'shape':[1,96,96,3],'dtype':'int8'},'output':{'shape':[1,2],'dtype':'int8'},
                'label_order':expected['labels'],'thresholds':{'int8':.45,'uncertain_low':.35,'uncertain_high':.55}}
            metrics={'model_sha256':digest,'locked_test_evaluated':True,'thresholds':contract['thresholds']}
            lock={'model_sha256':digest,'manifest_sha256':expected['manifest_sha256']}
            verify.write_json(root/'export/model-contract.json',contract)
            verify.write_json(root/'export/metrics.json',metrics)
            verify.write_json(root/'locked-test-lock.json',lock)
            (root/'export/model.h').write_text('0x61, 0x62, 0x63')
            validate_source(root,expected,'person')
            (root/'export/model.h').write_text('0x61, 0x62, 0x64')
            with self.assertRaisesRegex(ValueError,'header'):
                validate_source(root,expected,'person')
            contract['thresholds']['int8']=.5
            verify.write_json(root/'export/model-contract.json',contract)
            with self.assertRaisesRegex(ValueError,'threshold'):
                validate_source(root,expected,'person')
            verify.write_json(root/'locked-test-lock.json',{})
            with self.assertRaisesRegex(ValueError,'lock/report'):
                validate_source(root,expected,'person')


class BundleBuildTests(unittest.TestCase):
    def test_allowlist_roundtrip_and_frozen_training_membership(self):
        with tempfile.TemporaryDirectory() as directory:
            base=Path(directory); repo=base/'repo'; evidence=base/'evidence'; source=evidence/'person'
            export=source/'export'; fixture=export/'fixtures/1'; fixture.mkdir(parents=True)
            native=b'\x00'*27648; encoded=b'\x80'*27648
            (fixture/'input-rgb96.bin').write_bytes(native)
            (fixture/'input-int8.bin').write_bytes(encoded)
            sample={'image_id':1,'split':'train','rgb_sha256':verify.sha256(fixture/'input-rgb96.bin'),
                    'source_url':'https://example.invalid/image','flickr_url':'https://example.invalid/original',
                    'license':{'name':'test source metadata','url':'https://example.invalid/license'}}
            verify.write_json(source/'manifest.json',{'train':[sample],'validation':[],'test':[]})
            (export/'model.tflite').write_bytes(b'abc')
            digest=verify.sha256(export/'model.tflite')
            manifest_digest=verify.sha256(source/'manifest.json')
            spec={'evidence_folder':'person','filename':'model.tflite','header':'model.h','bytes':3,'sha256':digest,
                  'manifest_sha256':manifest_digest,'version':'test','preprocessing_version':'rgb',
                  'input_shape':[1,96,96,3],'labels':['non_person','person'], 'binary_threshold':.45,
                  'uncertain_low':.35,'uncertain_high':.55,'classifier_fixtures':1}
            contract={'model_version':'test','model_sha256':digest,'preprocessing':{'version':'rgb'},
                      'input':{'shape':[1,96,96,3],'dtype':'int8'},'output':{'shape':[1,2],'dtype':'int8'},
                      'label_order':spec['labels'],'thresholds':{'int8':.45,'uncertain_low':.35,'uncertain_high':.55}}
            verify.write_json(export/'model-contract.json',contract)
            verify.write_json(export/'metrics.json',{'model_sha256':digest,'locked_test_evaluated':True,'thresholds':contract['thresholds']})
            verify.write_json(source/'locked-test-lock.json',{'model_sha256':digest,'manifest_sha256':manifest_digest})
            reference={'source':sample,'rgb_sha256':sample['rgb_sha256'],
                       'int8_sha256':verify.sha256(fixture/'input-int8.bin'),'int8_output':[[127,-128]]}
            verify.write_json(fixture/'reference.json',reference)
            (export/'model.h').write_text('0x61, 0x62, 0x63')
            for name in ('config.json','data-audit.json','initialization.json','selection.json'):
                verify.write_json(source/name,{})
            verify.write_json(export/'operator-inventory.json',{})
            (source/'selected.keras').write_bytes(b'checkpoint must stay private')
            (source/'credentials.json').write_text('must not be packaged')
            verify.write_json(repo/'ml/frozen-models.json',{'schema_version':1,'models':{'person':spec}})
            paths=['docs/device-contract.md','docs/hardware-api-update.md','docs/device-logs.md',
                   'ml/FROZEN_MODELS.md','ml/firmware_verify.py','ml/FIRMWARE_HANDOFF.md']
            paths += ['packages/contracts/'+n for n in ('device-check.v1.schema.json','heartbeat.v1.schema.json',
                'remote-command.v1.schema.json','command-ack.v1.schema.json','device-logs.v1.schema.json','openapi.json')]
            paths += ['packages/contracts/fixtures/'+n for n in ('check.v1.json','heartbeat.v1.json')]
            for name in paths:
                p=repo/name; p.parent.mkdir(parents=True,exist_ok=True); p.write_text('test support file')
            with patch('ml.firmware_bundle.subprocess.check_output',side_effect=['test-commit\n','']):
                result=build_bundle(repo,evidence,base/'bundle.zip','unit-bundle')
            self.assertEqual(len(verify.verify_bundle(Path(result['directory']))['fixtures']),1)
            with zipfile.ZipFile(result['zip']) as archive:
                self.assertIsNone(archive.testzip())
                self.assertTrue(all(n.startswith('unit-bundle/') for n in archive.namelist()))
                self.assertFalse(any(n.endswith('.keras') or 'credentials' in n for n in archive.namelist()))
            with self.assertRaisesRegex(ValueError,'fresh'):
                build_bundle(repo,evidence,base/'bundle.zip','unit-bundle')
            reference['source']=dict(sample,image_id=999)  # A claimed train row outside the pinned manifest.
            verify.write_json(fixture/'reference.json',reference)
            with patch('ml.firmware_bundle.subprocess.check_output',side_effect=['test-commit\n','']):
                with self.assertRaisesRegex(ValueError,'member'):
                    build_bundle(repo,evidence,base/'rejected.zip','rejected')
            self.assertFalse((base/'rejected.zip').exists())


if __name__=='__main__':
    unittest.main()
