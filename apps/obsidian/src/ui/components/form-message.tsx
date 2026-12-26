/** A failure under a form, announced when it appears. */
export function FormMessage({ message }: { message: string | null }) {
  if (message === null) return null;
  return (
    <p role="alert" className="text-small text-negative">
      {message}
    </p>
  );
}
