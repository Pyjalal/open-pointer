(() => {
  window.openPointerSpeech = ({ onState = () => {}, onError = () => {} } = {}) => {
    const engine = window.speechSynthesis;
    let current;
    function stop() {
      if (!current) return;
      current = undefined;
      engine.cancel();
      onState(false);
    }
    function play(text, { muted = false } = {}) {
      const voices = engine?.getVoices().filter(voice => voice.localService) || [];
      const voice = voices.find(item => item.lang.toLowerCase().startsWith('en')) || voices[0];
      if (!voice || !window.SpeechSynthesisUtterance) {
        onError('No local speech voice is available in Windows.');
        return;
      }
      stop();
      const utterance = new window.SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      if (muted) utterance.volume = 0;
      const finish = event => {
        if (current !== utterance) return;
        current = undefined;
        onState(false);
        if (event?.error && !['interrupted', 'canceled'].includes(event.error)) {
          onError('Windows could not read this answer aloud.');
        }
      };
      utterance.onend = finish;
      utterance.onerror = finish;
      current = utterance;
      onState(true);
      try { engine.speak(utterance); }
      catch { finish({ error: 'synthesis-failed' }); }
    }
    return { play, stop, get playing() { return Boolean(current); } };
  };
})();
