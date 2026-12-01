// 앱 안 웹푸시 토스트 - 문구 우선순위·종류별 구성·버튼 이동·반응형 위치. 실제 Chrome에서 돈다(`npm run test:browser`)

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { page } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { render } from 'vitest-browser-react';

import { clearAuthTokens } from '@/lib/auth/tokenStore';
import PushNotificationListener from './PushNotificationListener';

type ForegroundHandler = (payload: { data?: Record<string, string>; notification?: { title?: string; body?: string } }) => void;

const mocks = vi.hoisted(() => ({
  handler: null as ForegroundHandler | null,
  pathname: '/guardian',
  push: vi.fn(),
  accept: vi.fn(),
  savePending: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({ push: mocks.push, refresh: vi.fn() }),
}));
vi.mock('@/lib/fcm', () => ({
  listenForegroundMessages: (handler: ForegroundHandler) => {
    mocks.handler = handler;
    return () => {};
  },
}));
vi.mock('@/service/api/ward/connection', async importOriginal => ({
  ...(await importOriginal<typeof import('@/service/api/ward/connection')>()),
  acceptWardConnection: mocks.accept,
  refuseWardConnectionRequest: vi.fn(),
}));
vi.mock('@/lib/realtime/pendingConnectionRequests', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/realtime/pendingConnectionRequests')>()),
  removePendingConnectionRequest: vi.fn(),
  savePendingConnectionRequest: mocks.savePending,
}));

function renderListener() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <PushNotificationListener />
    </QueryClientProvider>,
  );
}

async function receive(payload: Parameters<ForegroundHandler>[0]) {
  await vi.waitFor(() => expect(mocks.handler).not.toBeNull());
  mocks.handler!(payload);
}

beforeEach(async () => {
  mocks.handler = null;
  mocks.pathname = '/guardian';
  mocks.push.mockReset();
  mocks.accept.mockReset().mockResolvedValue(undefined);
  mocks.savePending.mockReset();
  await page.viewport(1280, 800);
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('연결 요청 취소', () => {
  it('보호자가 요청을 취소하면 그 요청 팝업을 닫고 다른 요청 팝업은 남긴다 (QA CONN-N05)', async () => {
    mocks.pathname = '/ward';
    const screen = await renderListener();
    await receive({ data: { type: 'CONNECTION_REQUEST', connectionId: '31', title: '연결 요청', body: '박보호님의 요청' } });
    await receive({ data: { type: 'CONNECTION_REQUEST', connectionId: '32', title: '연결 요청', body: '김보호님의 요청' } });
    await expect.element(screen.getByText('박보호님의 요청')).toBeVisible();

    await act(async () => {
      window.dispatchEvent(new CustomEvent('careai:connection-request-cancelled', { detail: { connectionId: '31' } }));
    });

    expect(screen.getByText('박보호님의 요청').query()).toBeNull();
    await expect.element(screen.getByText('김보호님의 요청')).toBeVisible();
  });
});

describe('넘친 연결 요청', () => {
  it('팝업은 3개만 보이고, 넘친 연결 요청은 "N건 더 있어요"로 알려 내 가족 화면으로 보낸다 (QA CONN-A12)', async () => {
    mocks.pathname = '/ward';
    const screen = await renderListener();
    for (const id of ['41', '42', '43', '44', '45']) {
      await receive({ data: { type: 'CONNECTION_REQUEST', connectionId: id, title: '연결 요청', body: `요청 ${id}` } });
    }

    await expect.element(screen.getByText('요청 45')).toBeVisible();
    expect(screen.getByText('요청 42').query()).toBeNull();
    await expect.element(screen.getByText('연결 요청 2건이 더 있어요')).toBeVisible();

    await screen.getByRole('button', { name: '모두 보기' }).click();
    expect(mocks.push).toHaveBeenCalledWith('/ward/guardians');
    expect(screen.getByText('연결 요청 2건이 더 있어요').query()).toBeNull();
  });
});

describe('세션이 끝나면', () => {
  it('로그아웃(세션 정리)하면 앞 사람의 SOS 팝업을 닫고, 같은 알림이 다시 와도 다시 띄운다 (QA CONN-A21·NOTI-A51)', async () => {
    const screen = await renderListener();
    const sos = { data: { type: 'WARD_SOS', sosEventId: '9', title: '긴급 SOS', body: '김영자님 도움 요청' } };
    await receive(sos);
    await expect.element(screen.getByText('김영자님 도움 요청')).toBeVisible();

    await act(async () => clearAuthTokens());
    expect(screen.getByText('김영자님 도움 요청').query()).toBeNull();

    // 중복 방지 기록도 비워서, 다음 사람이 같은 알림을 받으면 보인다
    await act(async () => mocks.handler!(sos));
    await expect.element(screen.getByText('김영자님 도움 요청')).toBeVisible();
  });
});

describe('문구·구성', () => {
  it('data의 제목·본문을 먼저 쓰고 두 줄 본문을 줄바꿈으로 보여준다', async () => {
    const screen = await renderListener();
    await receive({
      data: { type: 'MEDICATION_MISSED', title: '복약 확인 요청', body: '첫 문장\n둘째 문장', wardId: 'w1', doseDate: 'd' },
      notification: { title: '옛 제목', body: '옛 본문' },
    });

    await expect.element(screen.getByText('복약 확인 요청')).toBeVisible();
    const body = screen.getByText(/첫 문장/).element();
    expect(body.textContent).toBe('첫 문장\n둘째 문장');
    expect(getComputedStyle(body).whiteSpace).toBe('pre-line');
    await expect.element(screen.getByText('복약', { exact: true })).toBeVisible();
    await expect.element(screen.getByText('방금')).toBeVisible();
  });

  it('복약 미복용은 값이 있을 때만 N번 중 M번 막대를 그린다', async () => {
    const screen = await renderListener();
    await receive({ data: { type: 'MEDICATION_MISSED', totalCount: '3', missedCount: '1', wardId: 'w', doseDate: 'a' } });
    await expect.element(screen.getByText('3번 중 2번 체크')).toBeVisible();

    await receive({ data: { type: 'MEDICATION_MISSED', wardId: 'w', doseDate: 'b' } });
    expect(screen.getByText(/번 중/).elements()).toHaveLength(1);
  });

  it('SOS는 긴급(assertive)으로 알리고 두 버튼이 각 화면으로 간다', async () => {
    const screen = await renderListener();
    await receive({ data: { type: 'WARD_SOS', sosEventId: '1', title: '긴급 SOS', body: '도움 요청' } });

    const toast = screen.getByRole('alert');
    await expect.element(toast).toHaveAttribute('aria-live', 'assertive');
    await screen.getByRole('button', { name: '가족 연락처' }).click();
    expect(mocks.push).toHaveBeenCalledWith('/guardian/wards');
  });

  it('SOS 제목·본문이 없으면 BE와 같은 형식의 예비 문구를 쓴다', async () => {
    const screen = await renderListener();
    await receive({ data: { type: 'WARD_SOS', sosEventId: '2', wardName: '김영희' } });

    await expect.element(screen.getByText('[긴급] 김영희님 SOS')).toBeVisible();
    await expect.element(screen.getByText('김영희님이 긴급 도움을 요청했습니다.')).toBeVisible();
  });

  it('보호자 이상감지의 실시간 보기는 그 카메라를 연다', async () => {
    const screen = await renderListener();
    await receive({ data: { type: 'ANOMALY_DETECTED', anomalyEventId: '9', sessionId: 'ward_x', detectedType: 'FIRE' } });

    await screen.getByRole('button', { name: '실시간 보기' }).click();
    expect(mocks.push).toHaveBeenCalledWith('/guardian/detection?session=ward_x');
  });

  it('피보호자 본인 이상감지에는 영상 버튼이 없다', async () => {
    mocks.pathname = '/ward';
    const screen = await renderListener();
    await receive({ data: { type: 'ANOMALY_DETECTED', anomalyEventId: '10', title: '실버브릿지', body: '불이 났어요' } });

    await expect.element(screen.getByText('불이 났어요')).toBeVisible();
    expect(screen.getByRole('button', { name: '실시간 보기' }).elements()).toHaveLength(0);
  });

  it('연결 요청은 기존처럼 대기 요청을 저장하고 수락할 수 있다', async () => {
    mocks.pathname = '/ward';
    const screen = await renderListener();
    await receive({ data: { type: 'CONNECTION_REQUEST', connectionId: '42' } });

    expect(mocks.savePending).toHaveBeenCalled();
    await screen.getByRole('button', { name: '수락' }).click();
    expect(mocks.accept).toHaveBeenCalledWith(42);
  });

  it('닫기 버튼에는 어떤 알림인지 이름이 있다', async () => {
    const screen = await renderListener();
    await receive({ data: { type: 'INQUIRY_ANSWERED', inquiryId: '3', title: '문의 답변', body: '답변이 왔어요' } });

    await screen.getByRole('button', { name: '문의 답변 알림 닫기' }).click();
    await expect.element(screen.getByText('답변이 왔어요')).not.toBeInTheDocument();
  });

  it('피보호자 촬영이 멈춘 앱 안 안내도 푸시와 같은 카드로 보이고, 누르면 카메라 화면으로 간다', async () => {
    mocks.pathname = '/ward/camera';
    const screen = await renderListener();
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent('careai:push', {
          detail: { data: { type: 'CAMERA_STOPPED', title: '카메라가 꺼졌어요', body: '첫 문장\n둘째 문장' } },
        }),
      );
    });

    await expect.element(screen.getByText('카메라가 꺼졌어요')).toBeVisible();
    await expect.element(screen.getByText('이상감지', { exact: true })).toBeVisible();
    expect(screen.getByText(/첫 문장/).element().textContent).toBe('첫 문장\n둘째 문장');
    await screen.getByText('카메라가 꺼졌어요').click();
    expect(mocks.push).toHaveBeenCalledWith('/ward/camera');
  });
});

describe('SOS 예비 문구 - 서버 푸시·OS 알림과 같은 "○○님이"', () => {
  it.each([
    ['남궁명진', '남궁명진님이 긴급 도움을 요청했습니다.'],
    ['김영희', '김영희님이 긴급 도움을 요청했습니다.'],
    [undefined, '어르신이 긴급 도움을 요청했습니다.'],
  ])('본문이 없으면 이름 %s → %s', async (wardName, body) => {
    const screen = await renderListener();
    await receive({ data: { type: 'WARD_SOS', sosEventId: '1', ...(wardName ? { wardName } : {}) } });
    await expect.element(screen.getByText(body)).toBeVisible();
  });

  it('서버 본문이 오면 그대로 쓴다', async () => {
    const screen = await renderListener();
    await receive({ data: { type: 'WARD_SOS', sosEventId: '1', wardName: '남궁명진', body: '남궁명진님이 계속 도움을 요청하고 있습니다.' } });
    await expect.element(screen.getByText('남궁명진님이 계속 도움을 요청하고 있습니다.')).toBeVisible();
  });

  it.each([375, 768, 1280])('%ipx 에서 예비 문구가 알림창 안에서 줄바꿈된다', async width => {
    await page.viewport(width, 800);
    const screen = await renderListener();
    await receive({ data: { type: 'WARD_SOS', sosEventId: '1', wardName: '남궁명진' } });
    const body = screen.getByText('남궁명진님이 긴급 도움을 요청했습니다.');
    await expect.element(body).toBeVisible();
    await Promise.all(document.getAnimations().map(animation => animation.finished));
    const section = document.querySelector('section')!.getBoundingClientRect();
    const text = body.element().getBoundingClientRect();
    expect(text.left).toBeGreaterThanOrEqual(section.left);
    expect(text.right).toBeLessThanOrEqual(section.right);
    expect(section.right).toBeLessThanOrEqual(width);
    expect(body.element().scrollWidth).toBeLessThanOrEqual(body.element().clientWidth);
    await screen.unmount();
  });
});

describe('반응형 위치', () => {
  it.each([
    [375, 'top'],
    [768, 'bottom'],
    [1280, 'bottom'],
  ])('%ipx 에서 잘리거나 겹치지 않는다', async (width, edge) => {
    await page.viewport(width, 800);
    const screen = await renderListener();
    await receive({ data: { type: 'WARD_SOS', sosEventId: '1', title: '긴급 SOS', body: '첫 줄\n둘째 줄' } });
    await receive({ data: { type: 'CONNECTION_ACCEPTED', connectionId: '2', title: '연결 수락', body: '연결되었습니다.' } });

    await vi.waitFor(() => expect(document.querySelectorAll('section')).toHaveLength(2));
    // 들어오는 움직임이 끝난 뒤의 자리를 잰다
    await Promise.all(document.getAnimations().map(animation => animation.finished));
    const [first, second] = [...document.querySelectorAll('section')].map(node => node.getBoundingClientRect());
    for (const rect of [first, second]) {
      expect(rect.left).toBeGreaterThanOrEqual(0);
      expect(rect.right).toBeLessThanOrEqual(width);
      expect(rect.top).toBeGreaterThanOrEqual(0);
      expect(rect.bottom).toBeLessThanOrEqual(800);
    }
    expect(first.bottom <= second.top || second.bottom <= first.top).toBe(true);

    const area = document.querySelector('section')!.parentElement!.getBoundingClientRect();
    if (edge === 'top') expect(area.top).toBeLessThan(40);
    else expect(800 - area.bottom).toBeLessThan(40);
    if (width > 520) expect(area.width).toBeLessThanOrEqual(360);
    await screen.unmount();
  });
});

// 하이드레이션 오류("1 Issue") 재발 방지 - 알림 영역은 서버 HTML에도 있어야 첫 클라이언트 렌더와 같다.
// (2026-10-31 gosky dev 서버가 알림 영역을 그리지 않던 옛 컴파일을 서버 렌더에 써서 어긋났다)
describe('서버 렌더와 첫 화면', () => {
  it.each(['/login', '/ward', '/guardian'])('%s: 서버 HTML에 알림 영역이 있고 하이드레이션 차이가 없다', async pathname => {
    mocks.pathname = pathname;
    const tree = () => (
      <QueryClientProvider client={new QueryClient()}>
        <PushNotificationListener />
      </QueryClientProvider>
    );
    const html = renderToString(tree());
    expect(html).toContain('aria-label="새 알림"');

    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.appendChild(container);
    const onRecoverableError = vi.fn();
    const root = await act(async () => hydrateRoot(container, tree(), { onRecoverableError }));
    expect(onRecoverableError).not.toHaveBeenCalled();
    act(() => root.unmount());
    container.remove();
  });
});

describe('말벗 질문 소리(점검 D M-12)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function spyAudio() {
    const sources: string[] = [];
    vi.spyOn(window, 'Audio').mockImplementation(function (this: unknown, src?: string) {
      sources.push(String(src));
      return { play: () => Promise.resolve() } as unknown as HTMLAudioElement;
    } as unknown as typeof Audio);
    return sources;
  }

  it('같은 시간대 안내가 두 번 와도(FCM 토큰 2개) 소리는 한 번만 난다', async () => {
    mocks.pathname = '/ward';
    const sources = spyAudio();
    const screen = await renderListener();
    const prompt = { data: { type: 'COMPANION_PROMPT', slot: '15:00', title: '질문이 도착했습니다', body: '오후 3시 안부 인사 시간이에요.' } };

    await receive(prompt);
    await receive(prompt);

    await expect.element(screen.getByText('오후 3시 안부 인사 시간이에요.')).toBeVisible();
    expect(screen.getByText('오후 3시 안부 인사 시간이에요.').all()).toHaveLength(1);
    expect(sources).toHaveLength(1);
    expect(sources[0]).toMatch(/^\/q-1500\.wav\?t=/);
  });

  it('다른 시간대 안내와 테스트 안내는 따로 울린다', async () => {
    mocks.pathname = '/ward';
    const sources = spyAudio();
    await renderListener();

    await receive({ data: { type: 'COMPANION_PROMPT', slot: '15:00', title: '질문이 도착했습니다', body: '3시' } });
    await receive({ data: { type: 'COMPANION_PROMPT', slot: '18:00', title: '질문이 도착했습니다', body: '6시' } });
    await receive({ data: { type: 'COMPANION_PROMPT', slot: '15:00', test: 'true', title: '질문이 도착했습니다', body: '3시 테스트' } });

    expect(sources).toHaveLength(3);
  });
});
