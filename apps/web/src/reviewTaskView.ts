type ReviewTaskSummary = {
  id: string;
  state: string;
  createdAt: string;
};

export type ReviewTaskDisplay = {
  id: string;
  display: "expanded" | "collapsed";
};

export function summarizeReviewTasksForChat(
  tasks: readonly ReviewTaskSummary[],
): ReviewTaskDisplay[] {
  const newestPending = [...tasks]
    .filter((task) => task.state === "pending")
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];

  return tasks.map((task) => ({
    id: task.id,
    display: task.id === newestPending?.id ? "expanded" : "collapsed",
  }));
}
