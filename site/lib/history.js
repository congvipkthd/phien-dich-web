// Lịch sử dịch: mục mới đứng đầu, giữ tối đa 200 mục không có sao.
const LIMIT = 200;

export function createHistory(initial, persist) {
  let items = Array.isArray(initial)
    ? initial.filter(i => i && i.id && ['vi', 'en', 'de'].includes(i.from) && ['vi', 'en', 'de'].includes(i.to)
      && typeof i.source === 'string' && typeof i.target === 'string') : [];
  const commit = list => { items = list; persist(items); };
  return {
    list: () => items,
    /** Cùng id thì cập nhật, nên gõ thêm chữ không tạo ra nhiều mục. */
    save({ id, from, to, source, target }) {
      const old = items.find(i => i.id === id)
        ?? items.find(i => i.from === from && i.to === to && i.source === source);
      const item = { id: old?.id ?? id ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`, from, to, source, target, star: old?.star ?? false };
      let plain = 0;
      commit([item, ...items.filter(i => i.id !== item.id)].filter(i => i.star || ++plain <= LIMIT));
      return item.id;
    },
    toggle: id => commit(items.map(i => (i.id === id ? { ...i, star: !i.star } : i))),
    remove: id => commit(items.filter(i => i.id !== id)),
    clear: () => commit(items.filter(i => i.star)),
  };
}
