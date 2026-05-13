import type { ReviewTask } from "@kosmc/core";
import { Pause, ShieldCheck, Square } from "lucide-react";
import type { ReviewTaskAction } from "../api";

export function ReviewTaskCard(props: {
  display: "expanded" | "collapsed";
  isBusy?: boolean;
  onAction: (task: ReviewTask, action: ReviewTaskAction) => void;
  task: ReviewTask;
}) {
  const isExpanded = props.display === "expanded";
  const canAct = props.task.state === "pending" && !props.isBusy;

  return (
    <article className={`reviewTask ${isExpanded ? "expanded" : "collapsed"}`}>
      <div className="reviewHeader">
        <div className="reviewTitle">
          <ShieldCheck size={16} aria-hidden="true" />
          <strong>{props.task.title}</strong>
        </div>
        <span className={`riskBadge ${props.task.riskLevel}`}>
          {props.task.riskLevel}
        </span>
      </div>

      <p className="taskAction">{props.task.proposedAction}</p>

      {isExpanded ? (
        <>
          <p className="taskBody">{props.task.body}</p>
          <dl className="taskMeta">
            <div>
              <dt>Lease</dt>
              <dd>{props.task.leaseId ?? "pending"}</dd>
            </div>
            <div>
              <dt>Script</dt>
              <dd>{props.task.scriptHash ?? "pending"}</dd>
            </div>
            <div>
              <dt>Capability</dt>
              <dd>{props.task.leaseScope?.capability ?? "review"}</dd>
            </div>
            <div>
              <dt>Decision</dt>
              <dd>{props.task.decision?.action ?? props.task.state}</dd>
            </div>
          </dl>
          <div className="reviewActions">
            {props.task.actions.map((action) => (
              <button
                disabled={!canAct}
                key={action}
                onClick={() => props.onAction(props.task, action)}
                type="button"
              >
                {actionIcon(action)}
                {actionLabel(action)}
              </button>
            ))}
          </div>
        </>
      ) : (
        <p className="taskCollapsed">
          {props.task.decision
            ? `${actionLabel(props.task.decision.action)} recorded.`
            : "Older review task collapsed."}
        </p>
      )}
    </article>
  );
}

function actionLabel(action: ReviewTaskAction): string {
  switch (action) {
    case "approve":
      return "Approve";
    case "reject":
      return "Reject";
    case "revise":
      return "Revise";
  }
}

function actionIcon(action: ReviewTaskAction) {
  switch (action) {
    case "approve":
      return <ShieldCheck size={15} aria-hidden="true" />;
    case "reject":
      return <Square size={15} aria-hidden="true" />;
    case "revise":
      return <Pause size={15} aria-hidden="true" />;
  }
}
