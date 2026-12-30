import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '15s', target: 500 },
    { duration: '30s', target: 2000 },
    { duration: '15s', target: 5000 },
    { duration: '15s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.001'],
    http_req_duration: ['p(95)<150'],
  },
};

const BASE_URL = __ENV.NEXBILL_API_URL || 'http://127.0.0.1:4310';

export default function () {
  const health = http.get(`${BASE_URL}/api/health`);
  check(health, {
    'health is 200': (r) => r.status === 200,
    'never returns 429 busy': (r) => r.status !== 429,
    'never returns 5xx': (r) => r.status < 500,
  });

  const dir = http.get(`${BASE_URL}/api/auth/directory?scope=retail`);
  check(dir, {
    'directory is 200': (r) => r.status === 200,
  });
  sleep(0.1);
}
