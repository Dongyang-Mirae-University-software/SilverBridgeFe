import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

import {
  formatReceivedAt,
  getMedicationProgress,
  getPushIconName,
  getPushKind,
  getPushRoute,
} from './PushNotificationListener.kind';

const require = createRequire(import.meta.url);
const swPush = require('../../public/push-sw-logic.js');

const TYPES = [
  'WARD_SOS',
  'ANOMALY_DETECTED',
  'ANOMALY_DETECTED_SELF',
  'ANOMALY_REVIEW_REQUIRED',
  'ANOMALY_REVIEW_SUMMARY',
  'ANOMALY_REVIEW_CONFLICTED',
  'CAMERA_LINK_LOST',
  'CAMERA_STOPPED',
  'MEDICATION_REMINDER',
  'MEDICATION_MISSED',
  'MEDICATION_STOPPED',
  'CONNECTION_REQUEST',
  'CONNECTION_ACCEPTED',
  'CONNECTION_REFUSED',
  'CONNECTION_FORCED',
  'CONNECTION_CANCELLED',
  'CONNECTION_DISCONNECTED',
  'INQUIRY_ANSWERED',
  'COMPANION_RISK',
  'COMPANION_RISK_PATTERN',
  'COMPANION_NOTICE',
  'COMPANION_PROMPT',
  'UNKNOWN',
];

describe('토스트와 브라우저 알림은 같은 종류·그림을 쓴다', () => {
  it.each(TYPES)('%s', type => {
    for (const detectedType of [undefined, 'FIRE', 'FALL', 'WEAPON', 'NORMAL']) {
      const data = { type, detectedType };
      expect(getPushKind(data)).toBe(swPush.getKind(data));
      expect(`/icons/push/${getPushIconName(data)}.png`).toBe(swPush.getIcon(data));
    }
  });
});

describe('안부 말벗 알림 종류(L-9)', () => {
  it.each([
    ['COMPANION_RISK', 'sos'],
    ['COMPANION_RISK_PATTERN', 'sos'],
    ['COMPANION_NOTICE', 'default'],
    ['COMPANION_PROMPT', 'default'],
  ])('%s는 %s 종류', (type, kind) => {
    expect(getPushKind({ type })).toBe(kind);
    expect(swPush.getKind({ type })).toBe(kind);
  });
});

describe('본인 이상감지 알림(점검 D)', () => {
  it('알림함의 ANOMALY_DETECTED_SELF는 기본 그림이 아니라 이상감지 그림·종류로 보인다', () => {
    expect(getPushKind({ type: 'ANOMALY_DETECTED_SELF' })).toBe('anomaly');
    expect(getPushIconName({ type: 'ANOMALY_DETECTED_SELF' })).toBe('icon-anomaly');
    expect(swPush.getIcon({ type: 'ANOMALY_DETECTED_SELF' })).toBe('/icons/push/icon-anomaly.png');
    expect(getPushRoute({ type: 'ANOMALY_DETECTED_SELF' }, 'WARD')).toBe('/ward');
  });
});

describe('토스트를 눌렀을 때도 브라우저 알림과 같은 화면으로 간다', () => {
  it.each(TYPES)('%s', type => {
    for (const role of ['GUARDIAN', 'WARD'] as const) {
      const data = { type, sessionId: 'ward_a1' };
      expect(getPushRoute(data, role)).toBe(swPush.getPath(data, role));
    }
  });
});

describe('테스트 안부 안내(test=true)', () => {
  it.each([
    [{ type: 'COMPANION_PROMPT', slot: '15:00', test: 'true' }, '/ward/companion?testSlot=15%3A00'],
    [{ type: 'COMPANION_PROMPT', slot: '15:00' }, '/ward/companion'],
    [{ type: 'COMPANION_PROMPT', slot: '15:00', test: 'false' }, '/ward/companion'],
    [{ type: 'COMPANION_PROMPT', slot: '16:00', test: 'true' }, '/ward/companion'],
    [{ type: 'COMPANION_PROMPT', test: 'true' }, '/ward/companion'],
  ])('%o → %s (토스트·브라우저 알림 같음)', (data, path) => {
    expect(getPushRoute(data, 'WARD')).toBe(path);
    expect(swPush.getPath(data, 'WARD')).toBe(path);
  });
});

describe('복약 미복용 막대', () => {
  it('두 값이 있으면 체크한 횟수를 계산한다', () => {
    expect(getMedicationProgress({ type: 'MEDICATION_MISSED', totalCount: '3', missedCount: '1' })).toEqual({
      total: 3,
      taken: 2,
      missed: 1,
    });
  });

  it.each([
    { type: 'MEDICATION_MISSED' },
    { type: 'MEDICATION_MISSED', totalCount: '2', missedCount: '3' },
    { type: 'MEDICATION_MISSED', totalCount: 'x', missedCount: '1' },
    { type: 'MEDICATION_REMINDER', totalCount: '3', missedCount: '1' },
  ])('값이 없거나 맞지 않으면 그리지 않는다 %o', data => {
    expect(getMedicationProgress(data)).toBeNull();
  });
});

describe('받은 시각', () => {
  it.each([
    [10_000, '방금'],
    [5 * 60_000, '5분 전'],
    [125 * 60_000, '2시간 전'],
  ])('%i ms 전 → %s', (elapsed, label) => {
    expect(formatReceivedAt(0, elapsed)).toBe(label);
  });
});
