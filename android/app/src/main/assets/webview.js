(() => {
  if (window.__audioScienceShell) return;
  window.__audioScienceShell = true;
  let port;
  let exporting = false;
  let paused = false;
  const tracks = new Set();
  const media = navigator.mediaDevices;
  if (media?.getUserMedia) {
    const capture = media.getUserMedia.bind(media);
    media.getUserMedia = async (...args) => {
      const stream = await capture(...args);
      if (paused) {
        stream.getTracks().forEach(track => track.stop());
        throw new DOMException('应用已进入后台，请返回后重新采集', 'AbortError');
      }
      for (const track of stream.getTracks()) {
        tracks.add(track);
        track.addEventListener('ended', () => tracks.delete(track), { once: true });
      }
      return stream;
    };
  }
  window.__audioSciencePause = () => {
    paused = true;
    for (const track of tracks) {
      track.stop();
      // stop() does not dispatch ended; the existing capture hook uses this event.
      track.dispatchEvent(new Event('ended'));
    }
    tracks.clear();
    document.querySelectorAll('audio, video').forEach(element => element.pause());
  };
  window.__audioScienceResume = () => { paused = false; };
  window.addEventListener('message', event => {
    if (event.data === 'audio-science-download-port' && event.ports.length === 1) {
      port?.close();
      port = event.ports[0];
    }
  });
  async function save(anchor) {
    if (exporting) return;
    exporting = true;
    try {
      if (!port) throw new Error('下载尚未就绪，请重试');
      // Fetch before the website revokes its short-lived object URL.
      const response = await fetch(anchor.href);
      const blob = await response.blob();
      if (blob.size > 16 * 1024 * 1024) throw new Error('文件超过 16 MiB，请在浏览器中下载');
      const reader = new FileReader();
      reader.onload = () => {
        port.postMessage(JSON.stringify({
          name: anchor.download || 'audio-science-download',
          type: blob.type || 'application/octet-stream',
          data: reader.result.split(',')[1],
        }));
        exporting = false;
      };
      reader.onerror = () => { exporting = false; alert('文件读取失败，请重试'); };
      reader.readAsDataURL(blob);
    } catch (error) {
      exporting = false;
      alert(error.message || '下载失败，请重试');
    }
  }
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.href.startsWith('blob:')) { void save(this); return; }
    return click.call(this);
  };
  document.addEventListener('click', event => {
    const anchor = event.target instanceof Element ? event.target.closest('a') : null;
    if (anchor?.href.startsWith('blob:')) {
      event.preventDefault();
      void save(anchor);
    }
  }, true);
})();
