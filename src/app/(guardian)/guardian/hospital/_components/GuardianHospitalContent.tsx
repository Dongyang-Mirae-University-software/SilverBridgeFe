'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import classNames from 'classnames/bind';

import { WardSelectorTabs, wardDisplayName } from '@/components/connections/WardSelectorTabs';
import { useGuardianActiveWards } from '@/hooks/useActiveConnections';
import { cancelReservation, createReservation } from '@/service/api/guardian/reservation';
import { guardianConnectionsQueryKey } from '@/service/query/guardian/connection';
import { IReservationCreateReq } from '@/service/interface/reservation';
import {
  availableSlotsQueryOptions,
  hospitalsQueryOptions,
  myReservationsQueryKey,
  myReservationsQueryOptions,
} from '@/service/query/guardian/reservation';
import { myProfileQueryOptions } from '@/service/query/user';
import { getUserProfileData } from '@/utils/auth/userProfile';
import {
  isReservationForbidden,
  formatDateShort,
  formatTime,
  isSlotPassed,
  kstNowTime,
  kstToday,
  reservationErrorMessage,
} from '@/utils/reservation/reservationView';
import { useKstNow } from '@/utils/reservation/useKstNow';
import { setSelectedWardId, useSelectedWard } from '@/store/selectedWardStore';
import styles from './GuardianHospitalContent.module.css';
import { HospitalConfirmStep } from './HospitalConfirmStep';
import { HospitalDateTimeStep } from './HospitalDateTimeStep';
import { HospitalListStep } from './HospitalListStep';
import { HospitalSearchStep } from './HospitalSearchStep';
import { createErrorMessage, PHONE_PATTERN, Pick, pickOf } from './hospitalBooking';
import { CheckIcon, XIcon } from './hospitalIcons';

const cx = classNames.bind(styles);

type Step = 'list' | 'search' | 'datetime' | 'confirm' | 'done';
type Booked = { date: string; time: string; hospitalName: string; department: string };

const STEPS: { step: Step; label: string }[] = [
  { step: 'search', label: '병원 고르기' },
  { step: 'datetime', label: '날짜·시간' },
  { step: 'confirm', label: '확인' },
];
const SLOT_PASSED_MESSAGE = '고르신 시간이 이미 지났어요. 다른 시간을 골라 주세요.';

// 보호자 병원 예약 - 목록 → 1. 병원 고르기 → 2. 진료과·날짜·시간 → 3. 확인 → 완료 (Claude 디자인 2026-10-30)
export function GuardianHospitalContent() {
  const queryClient = useQueryClient();
  const { activeWards, isLoading: isWardsLoading } = useGuardianActiveWards();
  const { data: profileResponse } = useQuery(myProfileQueryOptions);
  const guardian = getUserProfileData(profileResponse);

  const [step, setStep] = useState<Step>('list');
  const [pick, setPick] = useState<Pick | null>(null);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [query, setQuery] = useState('');
  const [hospitalPage, setHospitalPage] = useState(0);
  const [pastPage, setPastPage] = useState(0);
  // 피보호자 번호를 [바꾸기]로 고치거나, 번호가 없어 새로 적을 때만 쓴다
  const [phoneEditing, setPhoneEditing] = useState(false);
  const [phoneInput, setPhoneInput] = useState('');
  const [symptom, setSymptom] = useState('');
  const [booked, setBooked] = useState<Booked | null>(null);
  const [listNotice, setListNotice] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const [slotNotice, setSlotNotice] = useState<string | null>(null);
  const doneTitleRef = useRef<HTMLDivElement>(null);

  // 다른 화면(대시보드·챗봇 등)에서 고른 피보호자로 시작한다. 내 ACTIVE 목록에 없으면 첫 번째 피보호자
  const ward = useSelectedWard(activeWards, item => item.partnerUserId);
  const wardPhone = ward?.partnerPhone && PHONE_PATTERN.test(ward.partnerPhone) ? ward.partnerPhone : null;
  const patientPhone = wardPhone && !phoneEditing ? wardPhone : phoneInput.trim();

  const hospitalsQuery = useQuery(hospitalsQueryOptions);
  const hospitals = hospitalsQuery.data ?? [];
  const slotsQuery = useQuery(availableSlotsQueryOptions(pick?.hospital.id ?? null, date, pick?.department ?? ''));
  const reservationsQuery = useQuery({
    ...myReservationsQueryOptions(ward?.partnerUserId),
    enabled: Boolean(ward) && !isWardsLoading,
  });

  const { today, nowTime } = useKstNow();

  // 완료 화면이 뜨면 결과 제목으로 포커스를 옮겨 화면 읽기 프로그램이 바로 읽게 한다
  useEffect(() => {
    if (step === 'done') doneTitleRef.current?.focus();
  }, [step]);

  // 예약 서비스가 "연결된 피보호자가 아니에요"(403)라면 화면의 피보호자 목록이 낡은 것이다 - 새로 받는다.
  // 끊긴 사람이 목록에서 빠지면 useSelectedWard 가 남은 첫 번째 피보호자로 옮긴다
  const refreshWardsIfForbidden = (error: unknown) => {
    if (isReservationForbidden(error)) queryClient.invalidateQueries({ queryKey: guardianConnectionsQueryKey });
  };

  useEffect(() => {
    if (isReservationForbidden(reservationsQuery.error)) {
      queryClient.invalidateQueries({ queryKey: guardianConnectionsQueryKey });
    }
  }, [queryClient, reservationsQuery.error]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: myReservationsQueryKey });
    queryClient.invalidateQueries({ queryKey: ['reservation-slots'] });
  };

  const resetFlow = () => {
    setStep('list');
    setPick(null);
    setDate('');
    setTime('');
    setQuery('');
    setHospitalPage(0);
    setPhoneEditing(false);
    setPhoneInput('');
    setSymptom('');
    setSlotNotice(null);
    createMutation.reset();
  };

  const createMutation = useMutation({
    mutationFn: ({ wardId, body }: { wardId: string; body: IReservationCreateReq; hospitalName: string }) =>
      createReservation(wardId, body),
    // 병원 이름은 보낼 때의 값으로 - 화면 상태(pick)는 그 사이 바뀌었을 수 있다
    onSuccess: (_, { body, hospitalName }) => {
      invalidate();
      setBooked({
        date: body.reservationDate,
        time: body.reservationTime,
        hospitalName,
        department: body.department,
      });
      setStep('done');
    },
    // 그새 다른 예약이 시간을 잡았을 수 있어 빈 시간을 다시 받는다
    onError: error => {
      queryClient.invalidateQueries({ queryKey: ['reservation-slots'] });
      refreshWardsIfForbidden(error);
    },
  });

  const cancelMutation = useMutation({
    mutationFn: ({ wardId, reservationId }: { wardId: string; reservationId: number }) =>
      cancelReservation(wardId, reservationId),
    onSuccess: () => {
      invalidate();
      setListNotice({ tone: 'ok', text: '예약을 취소했어요.' });
    },
    onError: error => {
      setListNotice({ tone: 'bad', text: reservationErrorMessage(error) });
      refreshWardsIfForbidden(error);
    },
  });

  const choose = (next: Pick) => {
    setPick(next);
    setDate('');
    setTime('');
    setSlotNotice(null);
    setStep('datetime');
  };

  // 화면을 오래 열어 둔 사이 고른 시각이 지났으면 날짜·시간 단계로 되돌린다(예약 서비스도 오늘의 지난 시각은 막지 않는다)
  const slotStillAhead = () => {
    if (!isSlotPassed(date, time, kstToday(), kstNowTime())) return true;
    setTime('');
    setSlotNotice(SLOT_PASSED_MESSAGE);
    setStep('datetime');
    return false;
  };

  const submit = () => {
    if (!ward || !pick || !pick.department || !date || !time || !PHONE_PATTERN.test(patientPhone)) return;
    if (!slotStillAhead()) return;
    const guardianPhone = guardian?.phone && PHONE_PATTERN.test(guardian.phone) ? guardian.phone : undefined;
    const birthDate =
      ward.partnerBirthDate && /^\d{4}-\d{2}-\d{2}/.test(ward.partnerBirthDate)
        ? ward.partnerBirthDate.slice(0, 10)
        : undefined;
    const symptomSummary = symptom.trim();
    createMutation.mutate({
      wardId: ward.partnerUserId,
      hospitalName: pick.hospital.name,
      body: {
        hospitalId: pick.hospital.id,
        department: pick.department,
        reservationDate: date,
        reservationTime: time,
        // partnerName이 빈 문자열이면(QA CONN-A25) 병원에 빈 환자명이 그대로 전달되므로 화면에 보여준 이름과 같게 맞춘다
        patientName: wardName,
        phone: patientPhone,
        birthDate,
        guardianName: guardian?.name,
        guardianPhone,
        ...(symptomSummary ? { symptomSummary } : {}),
      },
    });
  };

  if (isWardsLoading) return <p className={cx('message')}>어르신 정보를 불러오는 중이에요.</p>;
  if (!ward) return <p className={cx('message')}>연결된 어르신이 없어요. 먼저 어르신을 연결해 주세요.</p>;

  // partnerName이 빈 문자열일 수 있다(QA CONN-A25) - WardSelectorTabs는 내부에서 이미 걸러 주지만
  // 여기서 직접 쓰는 화면 문구·예약 요청에는 각자 걸러야 한다
  const wardName = wardDisplayName(ward.partnerName);

  const stepIndex = STEPS.findIndex(item => item.step === step);
  const inFlow = stepIndex >= 0;

  return (
    <div className={cx('page')}>
      {(activeWards.length > 1 || inFlow) && (
        <div className={cx('head')}>
          {activeWards.length > 1 ? (
            // 다른 보호자 화면(대시보드·챗봇·복약)과 같은 피보호자 버튼. 예약 진행 중에는 고른 사람만 누를 수 없게 보인다.
            <section className={cx('wardPicker')} aria-label="진료받으실 분">
              <span>진료받으실 분</span>
              <WardSelectorTabs
                ariaLabel="진료받으실 분"
                wards={(inFlow ? [ward] : activeWards).map(item => ({
                  wardId: item.partnerUserId,
                  wardName: item.partnerName,
                  profileImage: item.partnerProfileImage,
                  wardRelation: item.wardRelation,
                }))}
                selectedWardId={ward.partnerUserId}
                disabled={inFlow}
                onSelect={wardId => {
                  setSelectedWardId(wardId);
                  setPastPage(0);
                  setListNotice(null);
                }}
              />
            </section>
          ) : (
            <span />
          )}
          {inFlow && (
            <button
              type="button"
              className={cx('btn', 'ghost', 'headButton')}
              disabled={createMutation.isPending}
              onClick={resetFlow}
            >
              <XIcon />
              예약 취소
            </button>
          )}
        </div>
      )}

      {inFlow && (
        <ol className={cx('progress')} aria-label="예약 단계">
          {STEPS.map((item, i) => (
            <li
              key={item.step}
              className={cx('progressItem', { reached: i <= stepIndex, current: i === stepIndex })}
              aria-current={i === stepIndex ? 'step' : undefined}
            >
              <span className={cx('progressBar')} />
              <span className={cx('progressLabel')}>
                {i + 1}. {item.label}
              </span>
            </li>
          ))}
        </ol>
      )}

      {step === 'list' && (
        <HospitalListStep
          wardName={wardName}
          reservations={reservationsQuery.data ?? []}
          isLoading={reservationsQuery.isLoading}
          error={reservationsQuery.isError ? reservationsQuery.error : null}
          onRetry={() => reservationsQuery.refetch()}
          hospitals={hospitals}
          today={today}
          nowTime={nowTime}
          pastPage={pastPage}
          onPastPage={setPastPage}
          notice={listNotice}
          isCanceling={cancelMutation.isPending}
          onAskCancel={() => setListNotice(null)}
          onCancel={reservationId =>
            cancelMutation.mutateAsync({ wardId: ward.partnerUserId, reservationId }).then(
              () => true,
              () => false,
            )
          }
          onNew={() => {
            setListNotice(null);
            setStep('search');
          }}
          onRebook={next => {
            setListNotice(null);
            choose(next);
          }}
        />
      )}

      {step === 'search' && (
        <HospitalSearchStep
          hospitals={hospitals}
          isLoading={hospitalsQuery.isLoading}
          error={hospitalsQuery.isError ? hospitalsQuery.error : null}
          onRetry={() => hospitalsQuery.refetch()}
          query={query}
          onQuery={value => {
            setQuery(value);
            setHospitalPage(0);
          }}
          page={hospitalPage}
          onPage={setHospitalPage}
          onChoose={hospital => choose(pickOf(hospital))}
        />
      )}

      {step === 'datetime' && pick && (
        <HospitalDateTimeStep
          pick={pick}
          onDepartment={department => {
            setPick({ ...pick, department });
            setTime('');
            setSlotNotice(null);
          }}
          onChangeHospital={() => setStep('search')}
          today={today}
          nowTime={nowTime}
          date={date}
          onDate={value => {
            setDate(value);
            setTime('');
            setSlotNotice(null);
          }}
          time={time}
          onTime={value => {
            setTime(value);
            setSlotNotice(null);
          }}
          slots={slotsQuery.data}
          slotsLoading={slotsQuery.isFetching && !slotsQuery.data}
          slotsError={slotsQuery.isError ? slotsQuery.error : null}
          onRetrySlots={() => slotsQuery.refetch()}
          notice={slotNotice}
          onNext={() => {
            if (!slotStillAhead()) return;
            createMutation.reset();
            setStep('confirm');
          }}
        />
      )}

      {step === 'confirm' && pick && (
        <HospitalConfirmStep
          pick={pick}
          date={date}
          time={time}
          wardName={wardName}
          wardPhone={wardPhone}
          phoneEditing={phoneEditing}
          phoneInput={phoneInput}
          patientPhone={patientPhone}
          onEditPhone={() => {
            setPhoneEditing(true);
            setPhoneInput(wardPhone ?? '');
          }}
          onPhoneInput={setPhoneInput}
          symptom={symptom}
          onSymptom={setSymptom}
          isPending={createMutation.isPending}
          errorText={createMutation.isError ? createErrorMessage(createMutation.error, wardName) : null}
          onBack={() => setStep('datetime')}
          onSubmit={submit}
        />
      )}

      {step === 'done' && booked && (
        <div className={cx('card', 'doneCard')} role="status">
          <span className={cx('doneCheck')}>
            <CheckIcon />
          </span>
          <div ref={doneTitleRef} tabIndex={-1} className={cx('doneTitle')}>
            예약했어요
          </div>
          {/* 날짜와 시각을 따로 줄에 둔다 - 한 줄에 두면 좁은 화면에서 "오후 / 12시 30분"처럼 갈라진다 */}
          <div className={cx('doneSummary')}>
            <div className={cx('doneDate')}>{formatDateShort(booked.date)}</div>
            <div className={cx('doneTime', 'brandText')}>{formatTime(booked.time)}</div>
            <div className={cx('doneWhere')}>
              {booked.hospitalName} · {booked.department}
            </div>
          </div>
          <button
            type="button"
            className={cx('btn', 'primary', 'doneButton')}
            onClick={() => {
              setBooked(null);
              resetFlow();
            }}
          >
            확인
          </button>
        </div>
      )}
    </div>
  );
}
