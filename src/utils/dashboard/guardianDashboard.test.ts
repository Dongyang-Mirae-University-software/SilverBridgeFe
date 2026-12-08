import { describe, expect, it } from 'vitest';

import { isDashboardSectionUnavailable } from './guardianDashboard';
import { GuardianDashboardResponse } from '@/service/interface/guardian/dashboard';

const BASE: GuardianDashboardResponse = {
  pendingActions: { total: 0, anomaly: 0, medication: 0 },
  wards: [],
  anomalyDetection: { needsReviewCount: 0, latest: null },
  sos: { thisMonthCount: 0, latest: null },
  medication: { uncheckedCount: 0, mostUrgent: null },
  unavailable: [],
};

describe('isDashboardSectionUnavailable', () => {
  it('dashboard가 없으면(아직 로딩 중) false', () => {
    expect(isDashboardSectionUnavailable(undefined, 'anomalyDetection')).toBe(false);
    expect(isDashboardSectionUnavailable(null, 'sos')).toBe(false);
  });

  it('섹션 값이 정상이고 unavailable에도 없으면 false', () => {
    expect(isDashboardSectionUnavailable(BASE, 'anomalyDetection')).toBe(false);
  });

  it('섹션 값이 null이면 unavailable 배열에 없어도 true', () => {
    const dashboard = { ...BASE, sos: null };
    expect(isDashboardSectionUnavailable(dashboard, 'sos')).toBe(true);
  });

  it('섹션 값은 있어도 unavailable 배열에 올라 있으면 true', () => {
    const dashboard = { ...BASE, unavailable: ['medication'] as GuardianDashboardResponse['unavailable'] };
    expect(isDashboardSectionUnavailable(dashboard, 'medication')).toBe(true);
  });

  it('다른 섹션이 실패해도 영향 없음', () => {
    const dashboard = { ...BASE, sos: null };
    expect(isDashboardSectionUnavailable(dashboard, 'anomalyDetection')).toBe(false);
    expect(isDashboardSectionUnavailable(dashboard, 'medication')).toBe(false);
  });
});
