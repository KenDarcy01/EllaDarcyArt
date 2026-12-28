import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phoneKind } from '../src/install.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko)';
const kind = (userAgent, maxTouchPoints = 5) => phoneKind({ userAgent, maxTouchPoints });

test('the steps match the phone and browser', () => {
  assert.equal(kind(`${IPHONE} Version/26.1 Mobile/15E148 Safari/604.1`), 'apple-safari');
  assert.equal(kind(`${IPHONE} CriOS/143.0.0.0 Mobile/15E148 Safari/604.1`), 'apple-other');
  assert.equal(kind('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15'), 'apple-safari', 'iPad');
  assert.equal(kind(`${ANDROID} Chrome/143.0.0.0 Mobile Safari/537.36`), 'android-chrome');
  assert.equal(kind(`${ANDROID} SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36`), 'android-samsung');
  assert.equal(kind('Mozilla/5.0 (Android 16; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0'), 'android-other');
});

test('a link opened inside another app asks for the browser first', () => {
  assert.equal(kind(`${IPHONE} Mobile/15E148 Instagram 400.0.0`), 'apple-inside-app');
  assert.equal(kind(`${ANDROID.replace('K)', 'Pixel 9; wv)')} Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36`), 'android-inside-app');
});

test('a computer is not offered the app', () => {
  assert.equal(kind('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36', 10), null);
  assert.equal(kind('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.1 Safari/605.1.15', 0), null);
});
