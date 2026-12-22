/** @jsxImportSource @solidjs/web */

/** Green while the site is up to date, amber or red when it needs attention. */
export function StateDot(props: { state?: string }) {
  return (
    <span
      class='size-[7px] flex-none rounded-full bg-success data-[state="Changes_pending"]:bg-warning data-[state="Review_required"]:bg-danger'
      data-state={props.state || "Published"}
    />
  );
}
