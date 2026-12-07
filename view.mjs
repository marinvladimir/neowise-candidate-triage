const TOPIC_LABELS = {
  delivery: "Доставка",
  pricing: "Цены и стоимость",
  other: "Другое",
};

const withoutDraft = (kind, notice) => ({ kind, notice, topic: "", draft: "" });

export const pendingView = withoutDraft("pending", "Разбираем заявку…");

/**
 * Maps an API reply to what the manager sees. Every view sets all fields, so a draft from the
 * previous request cannot stay on screen. Anything unexpected falls back to manual review.
 */
export function viewFor(reply) {
  switch (reply?.status) {
    case "ready":
      return {
        kind: "ready",
        notice: "Черновик готов. Проверьте его перед отправкой клиенту.",
        topic: TOPIC_LABELS[reply.topic],
        draft: reply.draft,
      };
    case "invalid_input":
      return withoutDraft("invalid", "Введите текст заявки.");
    default:
      return withoutDraft(
        "manual",
        "Не удалось подготовить черновик. Разберите заявку вручную: прочитайте текст и ответьте клиенту сами.",
      );
  }
}
