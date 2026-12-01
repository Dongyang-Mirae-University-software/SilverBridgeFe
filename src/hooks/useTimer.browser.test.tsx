// 인증번호 남은 시간 - 화면이 멈춰 있던 동안의 시간도 반영하는지 고정한다(2026-11-24, 가입 문자 인증 만료 오표시)

import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

import useTimer from './useTimer';

function Probe({ seconds }: { seconds: number }) {
  const { formattedTime, isExpired, reset } = useTimer(seconds);
  return (
    <>
      <output data-testid="time">{formattedTime}</output>
      <button type="button" disabled={isExpired}>
        확인
      </button>
      <button type="button" onClick={reset}>
        다시 받기
      </button>
    </>
  );
}

describe('useTimer', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('다른 앱에 다녀오면 멈춰 있던 시간만큼 바로 줄어든다', async () => {
    const base = Date.now();
    const now = vi.spyOn(Date, 'now').mockReturnValue(base);
    const screen = await render(<Probe seconds={300} />);
    await expect.element(screen.getByTestId('time')).toHaveTextContent('05:00');

    // 문자 앱에 2분 있는 동안 타이머가 한 번도 돌지 않은 상황
    now.mockReturnValue(base + 120_000);
    document.dispatchEvent(new Event('visibilitychange'));

    await expect.element(screen.getByTestId('time')).toHaveTextContent('03:00');
    await expect.element(screen.getByRole('button', { name: '확인' })).toBeEnabled();
  });

  it('5분이 지난 뒤 돌아오면 바로 만료로 보이고 확인 버튼이 꺼진다', async () => {
    const base = Date.now();
    const now = vi.spyOn(Date, 'now').mockReturnValue(base);
    const screen = await render(<Probe seconds={300} />);

    // 오늘 prod에서 본 경우: 발송 5분 48초 뒤 확인
    now.mockReturnValue(base + 348_000);
    window.dispatchEvent(new Event('focus'));

    await expect.element(screen.getByTestId('time')).toHaveTextContent('00:00');
    await expect.element(screen.getByRole('button', { name: '확인' })).toBeDisabled();
  });

  it('화면이 계속 보이는 동안에는 1초마다 줄어든다', async () => {
    const screen = await render(<Probe seconds={3} />);
    await expect.element(screen.getByTestId('time')).toHaveTextContent('00:03');
    await expect.element(screen.getByTestId('time'), { timeout: 2500 }).toHaveTextContent('00:02');
  });

  // 점검 D M-13
  it('기기 시계를 뒤로 돌려도 처음 시간보다 커지지 않는다', async () => {
    const base = Date.now();
    const now = vi.spyOn(Date, 'now').mockReturnValue(base);
    const screen = await render(<Probe seconds={300} />);

    // 시계를 10분 뒤로 돌린 뒤 돌아옴 - "마감 - 지금"은 15분이 된다
    now.mockReturnValue(base - 600_000);
    // 그리기가 끝난 뒤 정확히 비교한다 - 바로 폴링하면 바뀌기 전 화면("05:00")에 통과하고, 부분 일치면 "15:00"도 통과한다
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(screen.getByTestId('time').element().textContent).toBe('05:00');
  });

  it('다시 받기(reset)를 누르면 처음 시간부터 다시 센다', async () => {
    const base = Date.now();
    const now = vi.spyOn(Date, 'now').mockReturnValue(base);
    const screen = await render(<Probe seconds={300} />);

    now.mockReturnValue(base + 348_000);
    window.dispatchEvent(new Event('focus'));
    await expect.element(screen.getByRole('button', { name: '확인' })).toBeDisabled();

    await screen.getByRole('button', { name: '다시 받기' }).click();
    await expect.element(screen.getByTestId('time')).toHaveTextContent('05:00');
    await expect.element(screen.getByRole('button', { name: '확인' })).toBeEnabled();

    now.mockReturnValue(base + 348_000 + 60_000);
    window.dispatchEvent(new Event('focus'));
    await expect.element(screen.getByTestId('time')).toHaveTextContent('04:00');
  });

  it('화면을 떠나면(언마운트) 타이머와 돌아옴 감지를 모두 정리한다', async () => {
    const clearSpy = vi.spyOn(window, 'clearInterval');
    const docRemove = vi.spyOn(document, 'removeEventListener');
    const winRemove = vi.spyOn(window, 'removeEventListener');
    const screen = await render(<Probe seconds={300} />);

    clearSpy.mockClear();
    await screen.unmount();

    expect(clearSpy).toHaveBeenCalled();
    expect(docRemove).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    expect(winRemove).toHaveBeenCalledWith('focus', expect.any(Function));
  });
});
