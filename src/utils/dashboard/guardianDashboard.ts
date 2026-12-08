import { GuardianDashboardResponse, GuardianDashboardUnavailableSection } from '@/service/interface/guardian/dashboard';

// 섹션이 null이거나 unavailable 배열에 올라 있으면 조회 실패로 본다(두 신호 중 하나라도 걸리면 불가).
// 섹션 값 자체를 보는 건 unavailable 배열이 누락돼도 안전하게 "조회 실패"로 판정하기 위해서다
export function isDashboardSectionUnavailable(
  dashboard: GuardianDashboardResponse | null | undefined,
  section: GuardianDashboardUnavailableSection,
) {
  if (!dashboard) return false;
  const sectionValue =
    section === 'anomalyDetection' ? dashboard.anomalyDetection : section === 'sos' ? dashboard.sos : dashboard.medication;
  return sectionValue == null || (dashboard.unavailable?.includes(section) ?? false);
}
