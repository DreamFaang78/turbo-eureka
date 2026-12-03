import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-950 px-4 text-center text-zinc-100">
      <p className="font-mono text-sm text-emerald-400">404</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">
        Edition not found
      </h1>
      <p className="mt-2 max-w-sm text-sm text-zinc-400">
        That Pulse archive date is missing or invalid.
      </p>
      <Link
        href="/pulse"
        className="mt-6 rounded-md bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-950 hover:bg-white"
      >
        Back to live Pulse
      </Link>
    </div>
  );
}
