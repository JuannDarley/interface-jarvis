/* Síntese, reconhecimento de voz, escuta manual e wake word. */

    let listeningRequested = false;
    let listeningTimeout = null;
    let speechGeneration = 0;
    let currentAudio = null;
    let currentAudioUrl = null;

    // Mantém os eventos da Web Speech API usando o reconhecedor nativo do aplicativo.
    const jarvisNativeSpeech = window.JarvisDesktopSpeech || window.JarvisNativeSpeech || window.JarvisAndroidSpeech;
    if (jarvisNativeSpeech) {
      window.SpeechRecognition = class {
        constructor() {
          this.active = false;
          const receive = ({ type, value }) => {
            if (type === 'start') this.onstart?.();
            if (type === 'result') this.onresult?.({ results: [[{ transcript: value }]] });
            if (type === 'error') { this.active = false; this.onerror?.({ error: value }); }
            if (type === 'end') { this.active = false; this.onend?.(); }
          };
          if (jarvisNativeSpeech.onEvent) jarvisNativeSpeech.onEvent(receive);
          else window.addEventListener('jarvis-native-speech', event => receive(event.detail));
        }
        start() {
          if (this.active) return;
          this.active = true;
          jarvisNativeSpeech.start();
        }
        stop() { this.active = false; jarvisNativeSpeech.stop(); }
        abort() { this.stop(); }
      };
    }

    async function speakText(text, onComplete) {
      if (!text || !text.trim()) {
        if (onComplete) onComplete();
        return;
      }

      // A chave da Fish Audio fica no backend Java, nunca no navegador.
      // O navegador chama o endpoint de síntese do backend Java.
      if (currentAudio) {
        currentAudio.pause();
        currentAudio.currentTime = 0;
        currentAudio = null;
      }
      if (currentAudioUrl) {
        URL.revokeObjectURL(currentAudioUrl);
        currentAudioUrl = null;
      }

      stopListening();
      const generation = ++speechGeneration;
      isBusy = true;
      setOrbState("speaking");
      setHudStatus("FALANDO...", "#ec4899");

      try {
        const response = await fetch(`${window.JARVIS_API_BASE_URL}/api/tts`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            text: text.trim()
          })
        });

        if (!response.ok) {
          const errorText = await response.text();
          throw new Error(`Servidor TTS HTTP ${response.status}: ${errorText}`);
        }

        const audioBlob = await response.blob();
        if (generation !== speechGeneration) return;
        currentAudioUrl = URL.createObjectURL(audioBlob);
        currentAudio = new Audio(currentAudioUrl);
        currentAudio.preload = "auto";

        const finishSpeech = () => {
          if (currentAudioUrl) {
            URL.revokeObjectURL(currentAudioUrl);
            currentAudioUrl = null;
          }
          currentAudio = null;
          isBusy = false;
          setOrbState("idle");
          setHudStatus("OCIOSO", "#c084fc");
          if (onComplete) onComplete();

        };

        currentAudio.onended = finishSpeech;
        currentAudio.onerror = () => {
          console.error("Jarvis: erro ao reproduzir o áudio recebido do servidor.");
          finishSpeech();
        };

        await currentAudio.play();
      } catch (error) {
        if (generation !== speechGeneration) return;
        console.error("Erro no servidor TTS do Jarvis:", error);
        isBusy = false;
        setOrbState("idle");
        setHudStatus("OCIOSO", "#c084fc");
        showToast(`Erro na voz do Jarvis: ${error.message}`);
        if (onComplete) onComplete();

      }
    }

    function stopSpeaking() {
      speechGeneration++;
      stopListening();
      if (currentAudio) {
        currentAudio.pause();
        currentAudio.currentTime = 0;
        currentAudio = null;
      }
      if (currentAudioUrl) {
        URL.revokeObjectURL(currentAudioUrl);
        currentAudioUrl = null;
      }
      isBusy = false;
      setOrbState("idle");
      setHudStatus("OCIOSO", "#c084fc");
      showToast("Fala interrompida.");

    }

    if (btnStopSpeech) btnStopSpeech.addEventListener("click", stopSpeaking);

    function initSpeechRecognition() {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SpeechRecognition) {
        setHudStatus("SEM SUPORTE A VOZ", "#ef4444");
        showToast("Seu navegador não possui suporte à Web Speech API. Use o campo de texto.");
        return;
      }

      recognition = new SpeechRecognition();
      recognition.lang = "pt-BR";
      recognition.continuous = false;
      recognition.interimResults = false;

      recognition.onstart = () => {
        if (!listeningRequested) { recognition.abort(); return; }
        clearTimeout(listeningTimeout);
        listeningTimeout = setTimeout(stopListening, 15000);
        if (!isBusy) {
          setOrbState("listening");
          setHudStatus("ESCUTANDO...", "#22d3ee");
        }
      };

      recognition.onresult = (event) => {
        // ENQUANTO O TTS FALA OU O JARVIS PENSA, IGNORE O RECONHECIMENTO
        if (isBusy || !listeningRequested) return;

        const lastResultIndex = event.results.length - 1;
        const transcript = event.results[lastResultIndex][0].transcript.trim();
        if (!transcript) return;

        handleIncomingVoice(transcript);
      };

      recognition.onerror = (event) => {
        const messages = {
          'not-allowed': 'Autorize JARVIS Voz em Ajustes do Sistema → Privacidade e Segurança → Microfone e Reconhecimento de Fala. No celular, confira as permissões do aplicativo.',
          'service-not-allowed': 'O reconhecimento de voz está indisponível. Confira a permissão de Reconhecimento de Fala e a conexão com a internet.',
          'audio-capture': 'Não foi possível abrir o microfone. Confira o dispositivo de entrada e as permissões.',
          'network': 'O serviço de reconhecimento de voz não respondeu. Confira a conexão e tente novamente.',
          'no-speech': 'Não ouvi uma fala. Ative o microfone e tente novamente.',
          'timeout': 'A escuta demorou demais. Confira as permissões e tente novamente.'
        };
        stopListening({ abort: false });
        if (event.error !== 'aborted') {
          setHudStatus("VOZ INDISPONÍVEL", "#ef4444");
          showToast(messages[event.error] || 'Não foi possível reconhecer a fala. Tente novamente.');
        }
      };

      recognition.onend = () => stopListening({ abort: false });
    }

    function stopListening({ abort = true } = {}) {
      const wasListening = listeningRequested;
      listeningRequested = false;
      isUserListeningToggled = false;
      clearTimeout(listeningTimeout);
      listeningTimeout = null;
      if (wasListening && abort) recognition?.abort();
      btnToggleMic.setAttribute("aria-pressed", "false");
      btnToggleMic.title = "Ativar microfone";
      if (!isBusy && wasListening) {
        setOrbState("idle");
        setHudStatus("OCIOSO", "#c084fc");
      }
    }

    function startListening() {
      if (!recognition || isBusy || listeningRequested) return;
      listeningRequested = true;
      isUserListeningToggled = true;
      btnToggleMic.setAttribute("aria-pressed", "true");
      btnToggleMic.title = "Parar de ouvir";
      try {
        // Allow the initial OS permission prompt; actual capture gets 15 seconds after onstart.
        listeningTimeout = setTimeout(stopListening, 45000);
        recognition.start();
      } catch (error) {
        stopListening();
        showToast("Não foi possível iniciar o microfone. Confira as permissões e tente novamente.");
      }
    }

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) stopListening();
    });

    // Clique no Orbe ou no botão de Microfone alterna a escuta manual
    reactorOrb.addEventListener("click", () => {
      triggerManualListening();
    });

    btnToggleMic.addEventListener("click", () => {
      triggerManualListening();
    });

    function triggerManualListening() {
      if (listeningRequested) {
        stopListening();
        showToast("Microfone desligado.");
        return;
      }
      if (isBusy) {
        stopSpeaking();
        return;
      }
      startListening();
      if (listeningRequested) showToast("Fale seu comando. A escuta termina automaticamente.");
    }

    /* ==========================================================================
       TRATAMENTO DE ENTRADA DE VOZ (WAKE WORD & COMANDOS)
       ========================================================================== */
    function normalizeStr(text) {
      return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
    }

    function handleIncomingVoice(rawTranscript) {
      const normalized = normalizeStr(rawTranscript);
      const manual = isUserListeningToggled;
      stopListening();
      const wake = CONFIG.wakeWord;

      // Atualiza visualmente o que o usuário disse
      speechUserText.textContent = `"${rawTranscript}"`;
      speechUserText.classList.remove("empty");

      // Verifica Wake Word ou se o usuário acionou o microfone manualmente
      const hasWakeWord = normalized.includes(wake) || normalized.includes("jarvis");

      if (hasWakeWord) {
        // Extrai o comando se a frase contiver a wake word seguida do pedido
        let command = rawTranscript;
        const regexWake = new RegExp(`(olá jarvis|ola jarvis|oi jarvis|ei jarvis|jarvis)`, 'gi');
        command = command.replace(regexWake, '').replace(/^[,.\s]+/, '').trim();

        if (command.length > 2) {
          processUserCommand(command);
        } else {
          // Apenas chamou a wake word
          const ack = `Às suas ordens, ${CONFIG.address}. Em que posso servi-lo?`;
          setDialogueText(null, ack);
          speakText(ack, startListening);
        }
      } else if (manual) {
        // Se ativado manualmente pelo clique, consome o comando direto
        isUserListeningToggled = false;
        processUserCommand(rawTranscript);
      }
    }

    // Entrada via campo de texto
    textCommandInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        const command = textCommandInput.value.trim();
        if (!command) return;
        textCommandInput.value = "";
        speechUserText.textContent = `"${command}"`;
        speechUserText.classList.remove("empty");
        processUserCommand(command);
      }
    });
