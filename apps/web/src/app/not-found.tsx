import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5">
      <h1 className="text-[28px] font-semibold">Page not found</h1>
      <p className="mt-2 text-muted">
        The page does not exist, or the feature behind it is switched off.
      </p>
      <Link href="/dashboard" className="mt-6 text-brand underline underline-offset-4">
        Go to your dashboard
      </Link>
    </main>
  );
}
