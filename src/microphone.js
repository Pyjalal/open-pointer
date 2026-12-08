(() => {
  async function encodeWav(bytes) {
    const audio = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(bytes);
    const channels = Array.from({ length: audio.numberOfChannels }, (_, index) => audio.getChannelData(index));
    const result = new ArrayBuffer(44 + audio.length * 2);
    const view = new DataView(result);
    const fourCC = (offset, value) => {
      for (let i = 0; i < 4; i++) view.setUint8(offset + i, value.charCodeAt(i));
    };
    fourCC(0, 'RIFF'); view.setUint32(4, result.byteLength - 8, true);
    fourCC(8, 'WAVE'); fourCC(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, 16000, true); view.setUint32(28, 32000, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    fourCC(36, 'data'); view.setUint32(40, result.byteLength - 44, true);
    for (let i = 0; i < audio.length; i++) {
      const sample = channels.reduce((sum, channel) => sum + channel[i], 0) / channels.length;
      view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true);
    }
    return result;
  }

  async function startMicrophone({ wav = false } = {}) {
    const mimeType = 'audio/webm;codecs=opus';
    if (!window.MediaRecorder?.isTypeSupported(mimeType)) throw new Error('WebM microphone recording is unavailable.');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    const release = () => stream.getTracks().forEach(track => track.stop());
    try {
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks = [];
      let discarded = false;
      let failure;
      let timer;
      function finish(discard = false) {
        if (discard) discarded = true;
        if (recorder.state === 'recording') recorder.stop();
      }
      const pageClosed = () => { finish(true); release(); };
      const result = new Promise((resolve, reject) => {
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        recorder.onerror = () => { failure = new Error('The microphone stopped unexpectedly.'); };
        recorder.onstop = async () => {
          clearTimeout(timer);
          window.removeEventListener('pagehide', pageClosed);
          release();
          if (failure) return reject(failure);
          if (discarded) return resolve(null);
          try {
            const bytes = await new Blob(chunks, { type: 'audio/webm' }).arrayBuffer();
            resolve(wav ? await encodeWav(bytes) : bytes);
          }
          catch (error) { reject(error); }
        };
      });
      recorder.start();
      timer = setTimeout(finish, 45000);
      window.addEventListener('pagehide', pageClosed, { once: true });
      return { finish, result };
    } catch (error) {
      release();
      throw error;
    }
  }
  window.openPointerMicrophone = startMicrophone;
})();
