export const STRUCT_IDS = {
  struct: 1,
  socket: 1,
  tunnel: 1,
  wallMod: 1,
};

export const parseTailNum = (id) => {
  const m = /_(\d+)$/.exec(String(id || ''));
  return m ? Number(m[1]) : 0;
};

export function angleDiff(a, b) {
  let d = Math.abs(a - b) % (Math.PI * 2);
  return d > Math.PI ? Math.PI * 2 - d : d;
}