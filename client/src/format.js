export const money = (value) =>
  `Rs ${Number(value || 0).toLocaleString("en-PK", { maximumFractionDigits: 2 })}`;

export const monthLabel = (period) => {
  if (!period) return "—";
  const [y, m] = String(period).split("-");
  const date = new Date(Number(y), Number(m) - 1, 1);
  if (Number.isNaN(date.getTime())) return period;
  return date.toLocaleDateString("en-GB", { month: "short", year: "numeric" });
};

export const dateLabel = (value) =>
  value ? new Date(value).toLocaleDateString("en-GB") : "—";
