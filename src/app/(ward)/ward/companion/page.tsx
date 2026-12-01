import type { Metadata } from 'next';
import PageLayout from '@/components/layout/PageLayout';
import { WardCompanionContent } from './_components/WardCompanionContent';

export const metadata: Metadata = { title: 'AI 기분 체크' };

export default function WardCompanionPage() {
  return (
    <PageLayout title="AI 기분 체크" hideTitle>
      <WardCompanionContent />
    </PageLayout>
  );
}
