// 웹푸시 알림 모양·이동 경로 규칙 (서비스 워커가 importScripts로 읽는다, 단위 테스트는 require로 읽는다).
// 브라우저 API를 부르지 않는 순수 함수만 둔다 - 표시·클릭 처리는 firebase-messaging-sw.js에 있다.
(function (root) {
  const ICON_DIR = '/icons/push/';
  const FCM_MSG = 'FCM_MSG';

  const KIND_BY_TYPE = {
    WARD_SOS: 'sos',
    ANOMALY_DETECTED: 'anomaly',
    ANOMALY_DETECTED_SELF: 'anomaly', // 피보호자 본인용 - 알림함 목록의 종류(푸시 data type은 ANOMALY_DETECTED)
    ANOMALY_REVIEW_REQUIRED: 'anomaly',
    ANOMALY_REVIEW_SUMMARY: 'anomaly',
    ANOMALY_REVIEW_CONFLICTED: 'anomaly',
    CAMERA_LINK_LOST: 'anomaly',
    CAMERA_STOPPED: 'anomaly', // 앱 안 안내 전용(피보호자 촬영이 멈춤) - 서버가 보내지 않는다
    MEDICATION_REMINDER: 'medication',
    MEDICATION_MISSED: 'medication',
    MEDICATION_STOPPED: 'medication',
    CONNECTION_REQUEST: 'connection',
    CONNECTION_ACCEPTED: 'connection',
    CONNECTION_REFUSED: 'connection',
    CONNECTION_FORCED: 'connection',
    CONNECTION_CANCELLED: 'connection',
    CONNECTION_DISCONNECTED: 'connection',
    DISCONNECTION: 'connection',
    // 안부 말벗 - 위험 신호는 SOS처럼 긴급(BE 강제 푸시·웹푸시 high와 같음), 기분 주의·안부 질문 안내는 일반 알림
    // (주의를 'anomaly'로 두면 "이상감지" 라벨·카메라 그림이 붙어 화재·낙상처럼 읽힌다)
    COMPANION_RISK: 'sos',
    COMPANION_RISK_PATTERN: 'sos',
    COMPANION_NOTICE: 'default',
    COMPANION_PROMPT: 'default',
  };

  // BE가 data에 title·body를 싣지 않았을 때만 쓰는 예비 문구
  const FALLBACK_TEXT = {
    WARD_SOS: data => [
      '긴급 SOS',
      `${data && data.wardName ? `${data.wardName}님이` : '어르신이'} 긴급 도움을 요청했습니다.`,
    ],
    ANOMALY_DETECTED: data => ['이상감지', `${(data && data.detectedTypeLabel) || '이상 상황'}이 감지되었습니다.`],
    ANOMALY_REVIEW_REQUIRED: () => ['이상감지 확인이 필요해요', '감지가 실제 상황이었는지 확인해 주세요.'],
    ANOMALY_REVIEW_SUMMARY: () => ['이상감지 확인이 필요해요', '확인하지 않은 이상감지가 있습니다.'],
    ANOMALY_REVIEW_CONFLICTED: () => ['판정 확인 요청', '다른 보호자와 판정이 다릅니다. 다시 확인해 주세요.'],
    CAMERA_LINK_LOST: () => ['카메라 연결 확인 필요', '카메라 영상이 확인되지 않습니다.'],
    CAMERA_STOPPED: () => ['카메라가 꺼졌어요', '카메라가 멈춰서 촬영을 껐어요. "카메라 켜기"를 눌러 다시 시작해 주세요.'],
    MEDICATION_REMINDER: () => ['복약 알림', '복용 시각이 되었습니다.'],
    MEDICATION_MISSED: () => ['복약 확인 요청', '체크되지 않은 복약이 있습니다.'],
    MEDICATION_STOPPED: () => ['복약 일정 중지', '복약 일정이 중지되었습니다. 다시 등록해 주세요.'],
    CONNECTION_REQUEST: () => ['연결 요청', '보호자가 연결을 요청했습니다.'],
    CONNECTION_ACCEPTED: () => ['연결 수락', '연결 요청이 수락되었습니다.'],
    CONNECTION_REFUSED: () => ['연결 거절', '연결 요청이 거절되었습니다.'],
    CONNECTION_FORCED: () => ['가족 연결', '가족 연결이 만들어졌습니다.'],
    CONNECTION_CANCELLED: () => ['연결 해제', '연결이 해제되었습니다.'],
    CONNECTION_DISCONNECTED: () => ['연결 해제', '연결이 해제되었습니다.'],
    DISCONNECTION: () => ['연결 해제', '연결이 해제되었습니다.'],
    INQUIRY_ANSWERED: () => ['문의 답변', '문의에 답변이 등록되었습니다.'],
    COMPANION_RISK: () => ['안부 대화 확인 필요', '안부 대화에서 살펴볼 신호가 있었어요.'],
    // 여러 날 위험 누적(BE 2026-11-11) - 피보호자당 7일에 1번
    COMPANION_RISK_PATTERN: () => ['안부 대화 확인 필요', '최근 며칠 안부 대화에서 걱정되는 말이 여러 번 있었어요.'],
    COMPANION_NOTICE: data => [
      '기분 변화 안내',
      `걱정·우울한 기분이 ${data && data.days ? `${data.days}일째` : '며칠째'} 이어지고 있어요.`,
    ],
    COMPANION_PROMPT: () => ['질문이 도착했습니다', '안부 인사 시간이에요. 오늘 이야기를 들려주세요.'],
  };

  const ANOMALY_ICON = { FIRE: 'fire', FALL: 'fall', WEAPON: 'weapon' };

  function getKind(data) {
    return KIND_BY_TYPE[data && data.type] || 'default';
  }

  function getIcon(data) {
    const kind = getKind(data);
    if (kind === 'anomaly') {
      const glyph = (data.type === 'ANOMALY_DETECTED' && ANOMALY_ICON[data.detectedType]) || 'anomaly';
      return `${ICON_DIR}icon-${glyph}.png`;
    }
    return `${ICON_DIR}icon-${kind}.png`;
  }

  function getContent(payload) {
    const data = (payload && payload.data) || {};
    const notification = (payload && payload.notification) || {};
    const fallback = FALLBACK_TEXT[data.type] ? FALLBACK_TEXT[data.type](data) : ['알림', ''];
    return {
      title: data.title || notification.title || fallback[0],
      body: data.body || notification.body || fallback[1],
    };
  }

  // 같은 대상의 알림은 한 장으로 묶는다(같은 SOS 연타가 알림 목록에 쌓이지 않게)
  function getTag(data) {
    data = data || {};
    const type = data.type || 'NOTICE';
    // SOS는 누를 때마다 sosEventId가 새로 생긴다 - 피보호자 단위로 묶고 renotify로 매번 다시 울린다
    if (type === 'WARD_SOS' && data.wardId) return `${type}:${data.wardId}`;
    // 복약 재알림은 같은 약을 attempt만 올려 다시 보낸다 - 날짜·회차를 넣어 이전 알림과 구분한다
    if (type === 'MEDICATION_REMINDER' && data.medicationId) {
      return [type, data.medicationId, data.doseDate, data.attempt].filter(Boolean).join(':');
    }
    // 안부 대화 위험 신호는 대화마다 한 번 온다 - 대화(sessionId)마다 따로 남긴다
    if (type === 'COMPANION_RISK' && data.sessionId) return `${type}:${data.sessionId}`;
    // 안부 인사 안내는 시간대마다 한 번 - 앞 시간대 안내를 소리 없이 덮지 않게 시간대로 나눈다
    // 테스트 안내는 정각 안내를 덮지 않게 따로 묶는다
    if (type === 'COMPANION_PROMPT' && data.slot) return isCompanionTest(data) ? `${type}:test:${data.slot}` : `${type}:${data.slot}`;
    const target =
      data.sosEventId ||
      data.incidentId ||
      data.anomalyEventId ||
      data.connectionId ||
      data.medicationId ||
      data.inquiryId ||
      data.summaryDate ||
      [data.wardId, data.doseDate].filter(Boolean).join('-');
    return target ? `${type}:${target}` : type;
  }

  // 알림 버튼은 보호자에게만 - 피보호자 본인이 받는 이상감지에는 영상 확인 화면이 없다
  function getActions(data, role) {
    if (role === 'WARD') return [];
    switch (data && data.type) {
      case 'WARD_SOS':
        return [
          { action: 'open-sos', title: 'SOS 화면 열기' },
          { action: 'family-contacts', title: '가족 연락처' },
        ];
      case 'ANOMALY_DETECTED':
        return [
          { action: 'view-clip', title: '영상 확인' },
          { action: 'view-live', title: '실시간 보기' },
        ];
      default:
        return [];
    }
  }

  function buildNotification(payload, role) {
    const data = (payload && payload.data) || {};
    const content = getContent(payload);
    const kind = getKind(data);
    const urgent = kind === 'sos' || data.type === 'ANOMALY_DETECTED';
    // 같은 tag의 알림이 남아 있으면 renotify가 false일 때 소리·진동 없이 교체된다 - 다시 알리는 종류는 true
    const renotify =
      urgent ||
      data.type === 'MEDICATION_REMINDER' ||
      data.type === 'COMPANION_RISK' ||
      data.type === 'COMPANION_RISK_PATTERN';
    return {
      title: content.title,
      options: {
        body: content.body,
        icon: getIcon(data),
        badge: `${ICON_DIR}badge.png`,
        tag: getTag(data),
        renotify,
        requireInteraction: data.type === 'WARD_SOS',
        actions: getActions(data, role),
        data,
      },
    };
  }

  // notification 블록이 있는 메시지는 Firebase 라이브러리가 이미 띄웠다 - 또 그리면 두 번 뜬다
  function shouldDraw(payload) {
    return Boolean(payload) && !payload.notification;
  }

  // 우리가 그린 알림은 data 그대로, 라이브러리가 그린 알림은 data.FCM_MSG.data 안에 들어 있다
  function getClickData(notificationData) {
    if (!notificationData) return {};
    const internal = notificationData[FCM_MSG];
    return (internal && internal.data) || notificationData;
  }

  // 테스트 계정용 안부 안내(test=true) - 그 시간대 시작 버튼을 띄우려고 시간대를 주소에 싣는다
  // FCM data 값은 문자열이라 'true'로 비교한다. 시간대가 정해진 5개가 아니면 일반 안내와 같게 연다
  const COMPANION_SLOTS = ['09:00', '12:00', '15:00', '18:00', '21:00'];

  function isCompanionTest(data) {
    return Boolean(data) && (data.test === 'true' || data.test === true) && COMPANION_SLOTS.indexOf(data.slot) >= 0;
  }

  function getCompanionPromptPath(data) {
    return isCompanionTest(data) ? `/ward/companion?testSlot=${encodeURIComponent(data.slot)}` : '/ward/companion';
  }

  function guardianOr(role, guardianPath, wardPath) {
    return role === 'WARD' ? wardPath : guardianPath;
  }

  // 역할을 모르면 보호자 경로로 연다 - 피보호자라면 RoleRouteGuard가 피보호자 홈으로 돌려보낸다
  function getPath(data, role, action) {
    const sessionQuery = data && data.sessionId ? `?session=${encodeURIComponent(data.sessionId)}` : '';
    switch (action) {
      case 'open-sos':
        return '/guardian/sos';
      case 'family-contacts':
        return '/guardian/wards';
      case 'view-clip':
        return '/guardian/detection';
      case 'view-live':
        return `/guardian/detection${sessionQuery}`;
      default:
        break;
    }
    switch (data && data.type) {
      case 'WARD_SOS':
        return '/guardian/sos';
      case 'ANOMALY_DETECTED':
        return guardianOr(role, `/guardian/detection${sessionQuery}`, '/ward');
      case 'ANOMALY_REVIEW_REQUIRED':
      case 'ANOMALY_REVIEW_SUMMARY':
      case 'ANOMALY_REVIEW_CONFLICTED':
      case 'CAMERA_LINK_LOST':
        return '/guardian/detection';
      case 'CAMERA_STOPPED':
        return '/ward/camera';
      case 'MEDICATION_REMINDER':
        return '/ward/medication';
      case 'MEDICATION_MISSED':
      case 'MEDICATION_STOPPED':
        return '/guardian/medication';
      case 'CONNECTION_REQUEST':
        return '/ward/guardians';
      case 'CONNECTION_ACCEPTED':
      case 'CONNECTION_REFUSED':
        return '/guardian/wards';
      case 'CONNECTION_FORCED':
      case 'CONNECTION_CANCELLED':
      case 'CONNECTION_DISCONNECTED':
      case 'DISCONNECTION':
        return guardianOr(role, '/guardian/wards', '/ward/guardians');
      case 'INQUIRY_ANSWERED':
        return '/guardian/inquiries';
      case 'COMPANION_RISK':
      case 'COMPANION_RISK_PATTERN':
      case 'COMPANION_NOTICE':
        return '/guardian/emotion';
      case 'COMPANION_PROMPT':
        return getCompanionPromptPath(data);
      default:
        return guardianOr(role, '/guardian', '/ward');
    }
  }

  // access token(JWT)의 role 값만 읽는다. 서명은 보지 않는다 - 이동할 화면을 고르는 데만 쓴다
  function getRoleFromToken(token) {
    if (!token || typeof token !== 'string') return null;
    try {
      const part = token.split('.')[1];
      if (!part) return null;
      const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
      const claims = JSON.parse(atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')));
      return claims.role === 'WARD' || claims.role === 'GUARDIAN' ? claims.role : null;
    } catch {
      return null;
    }
  }

  function getRoleFromPath(url) {
    try {
      const { pathname } = new URL(url);
      if (pathname.startsWith('/ward')) return 'WARD';
      if (pathname.startsWith('/guardian')) return 'GUARDIAN';
    } catch {
      return null;
    }
    return null;
  }

  const api = {
    buildNotification,
    getActions,
    getClickData,
    getContent,
    getIcon,
    getKind,
    getPath,
    getRoleFromPath,
    getRoleFromToken,
    getTag,
    shouldDraw,
  };

  root.SilverBridgePush = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
