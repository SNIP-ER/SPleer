const replies = {
  GetSettingsJson: '{}', GetPlayerState: 1,
  GetCurrentTrackIndex: 0, GetCurrentPosition: 10, GetTotalDuration: 200
};
window.chrome = { webview: { hostObjects: { musicLibrary: new Proxy({}, {
  get: (_, name) => async () => name === 'GetSpectrumJson'
    ? JSON.stringify(Array.from({ length: 48 }, Math.random))
    : replies[name] ?? '[]'
}) } } };

let frames = 0, ms = '?';
window.external.receiveMessage(t => ms = (performance.now() - t).toFixed(1));
(function tick() { frames++; requestAnimationFrame(tick); })();
addEventListener('load', () => {
  const box = document.body.appendChild(document.createElement('div'));
  box.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:9999;background:#000;color:#0f0;padding:4px';
  setInterval(() => {
    box.textContent = `FPS ${frames}, C# ${ms} мс`;
    frames = 0;
    window.external.sendMessage(String(performance.now()));
  }, 1000);
});