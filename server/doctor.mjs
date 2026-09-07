const base = (process.env.OMLX_BASE_URL || 'http://127.0.0.1:8000/v1').replace(
  /\/$/,
  '',
);
console.log(`检查接口：${base}/models`);
try {
  const r = await fetch(base + '/models', {
    headers: process.env.OMLX_API_KEY
      ? { Authorization: `Bearer ${process.env.OMLX_API_KEY}` }
      : {},
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw Error(`HTTP ${r.status}：请检查 oMLX API 密钥与地址。`);
  const ids = (await r.json()).data?.map((m) => m.id) || [];
  console.log('模型 ID：');
  ids.forEach((id) => console.log(`  ${id}`));
  if (process.env.OMLX_MODEL && !ids.includes(process.env.OMLX_MODEL))
    throw Error('OMLX_MODEL 与列表不匹配。');
  if (!process.env.OMLX_MODEL && ids.length !== 1)
    throw Error('请在 .env 中填写要使用的 OMLX_MODEL。');
  console.log('模型列表检查通过。请登录网页发送一条问题，验证实际推理。');
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
