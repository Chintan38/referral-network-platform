'use client';

import { useRouter } from 'next/navigation';
import { ConnectionForm } from '@/components/connection-form';
import { PageHeader } from '@/components/page-header';

export default function NewConnectionPage() {
  const router = useRouter();
  return (
    <>
      <PageHeader
        title="Add a connection"
        description="Someone you know at a company. The company, department and level are used to match asks; nothing about the person is shown to anyone."
      />
      <ConnectionForm onSaved={() => router.push('/connections')} />
    </>
  );
}
