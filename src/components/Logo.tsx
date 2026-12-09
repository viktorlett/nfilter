const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

/** The app's name as users see it. Technical names (package, cookies, tables) stay "nfilter". */
export const APP_NAME = "nFilter";

/** Brand mark: the accent-gradient tile with an "n", optionally followed by the gradient "nFilter" wordmark. */
export function Logo({ size = "md", wordmark = true, className }: { size?: "sm" | "md" | "lg"; wordmark?: boolean; className?: string }) {
  const tile = { sm: "h-8 w-8 rounded-xl text-base", md: "h-10 w-10 rounded-2xl text-lg", lg: "h-11 w-11 rounded-2xl text-xl" }[size];
  return (
    <span className={cx("inline-flex items-center gap-2.5", className)}>
      <span aria-hidden className={cx("flex shrink-0 items-center justify-center bg-accent-gradient font-extrabold text-white shadow-accent", tile)}>
        n
      </span>
      {wordmark && (
        <span className={cx("bg-accent-gradient bg-clip-text font-extrabold tracking-tight text-transparent", size === "lg" ? "text-xl" : "text-lg")}>
          {APP_NAME}
        </span>
      )}
    </span>
  );
}
