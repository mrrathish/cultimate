import unittest
from google.genai import types
from app.voice import live_vad_config

class AcousticConfig(unittest.TestCase):
    def test_original_profile_unchanged(self):
        self.assertEqual(live_vad_config('auto'), {'disabled':False,'silence_duration_ms':700,'prefix_padding_ms':250,'start_of_speech_sensitivity':'START_SENSITIVITY_HIGH','end_of_speech_sensitivity':'END_SENSITIVITY_HIGH'})
    def test_provider_profile_and_client_vad(self):
        cfg=live_vad_config('auto','noise')
        self.assertEqual(cfg['silence_duration_ms'],1000)
        self.assertEqual(cfg['start_of_speech_sensitivity'],'START_SENSITIVITY_LOW')
        sdk=types.LiveConnectConfig(response_modalities=['AUDIO'],realtime_input_config={'automatic_activity_detection':cfg})
        self.assertEqual(sdk.realtime_input_config.automatic_activity_detection.silence_duration_ms,1000)
        self.assertEqual(live_vad_config('handsfree','noise'),{'disabled':True})
        self.assertEqual(live_vad_config('manual','noise'),{'disabled':True})
        with self.assertRaises(ValueError):live_vad_config('auto','unknown')
