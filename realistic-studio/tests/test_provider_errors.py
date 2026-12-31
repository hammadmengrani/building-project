import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from provider_errors import rate_limit_message, rate_limit_wait_seconds


class QuotaMessageTests(unittest.TestCase):
    def test_provider_wait_and_quota_headers_are_shown(self):
        exc=SimpleNamespace(response=SimpleNamespace(headers={'retry-after':'2.3','x-ratelimit-remaining-requests':'0','x-ratelimit-reset-requests':'2h3m','x-ratelimit-remaining-tokens':'100'}))
        message=rate_limit_message(exc)
        self.assertIn('3 seconds',message)
        self.assertIn('daily requests: 0; reset in 2h3m',message)
        self.assertIn('minute tokens: 100',message)
        self.assertIn('No automatic retry',message)

    def test_wait_uses_token_window_reset_when_still_within_retry_cap(self):
        exc=SimpleNamespace(response=SimpleNamespace(headers={
            'retry-after':'2',
            'x-ratelimit-remaining-tokens':'5306',
            'x-ratelimit-reset-tokens':'20.205s',
            'x-ratelimit-remaining-requests':'98',
            'x-ratelimit-reset-requests':'28m48s',
        }))
        wait=rate_limit_wait_seconds(exc, 45)
        self.assertGreater(wait, 20)
        self.assertLessEqual(wait, 21)
        self.assertIn('One automatic retry',rate_limit_message(exc, retried=True))
        self.assertNotIn('No automatic retry',rate_limit_message(exc, retried=True))

    def test_wait_skips_retry_when_limit_reset_is_far_away(self):
        exc=SimpleNamespace(response=SimpleNamespace(headers={'retry-after':'2','x-ratelimit-reset-tokens':'2m'}))
        self.assertIsNone(rate_limit_wait_seconds(exc, 45))

    def test_missing_headers_do_not_invent_wait_time(self):
        self.assertIn('Exact reset time was not provided',rate_limit_message(Exception('private response content')))
        self.assertNotIn('private response content',rate_limit_message(Exception('private response content')))

    def test_unexpected_header_values_are_not_exposed(self):
        exc=SimpleNamespace(response=SimpleNamespace(headers={'retry-after':'secret-value','x-ratelimit-remaining-requests':'0','x-ratelimit-reset-requests':'unexpected secret'}))
        self.assertNotIn('secret',rate_limit_message(exc))

if __name__=='__main__':unittest.main()
