// Transcrição de voz no próprio aparelho (Whisper via Transformers.js).
// Nenhum áudio sai do navegador; o modelo é baixado uma vez e fica guardado no aparelho.
import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1';

// Para mais precisão (e mais peso), troque por 'onnx-community/whisper-small'
const MODELO = 'onnx-community/whisper-base';
const TAXA = 16000;
const JANELA = 30 * TAXA;          // o Whisper trabalha em blocos de 30 s
const PROCURA = 4 * TAXA;          // procura uma pausa nos últimos 4 s do bloco
const QUADRO = TAXA / 10;          // 100 ms
const SILENCIO = 0.004;            // volume (RMS) abaixo do qual o bloco é ignorado

env.allowLocalModels = false;

const rms = (v, ini, fim) => {
  let s = 0;
  for (let i = ini; i < fim; i++) s += v[i] * v[i];
  return Math.sqrt(s / Math.max(1, fim - ini));
};

// Corta em blocos de até 30 s, preferindo cortar numa pausa para não partir palavras
const segmentar = pcm => {
  const blocos = [];
  let ini = 0;
  while (ini < pcm.length) {
    let fim = Math.min(ini + JANELA, pcm.length);
    if (fim < pcm.length) {
      let melhor = fim, menor = Infinity;
      for (let p = fim - PROCURA; p + QUADRO <= fim; p += QUADRO) {
        const e = rms(pcm, p, p + QUADRO);
        if (e < menor) { menor = e; melhor = p + QUADRO / 2; }
      }
      fim = Math.round(melhor);
    }
    blocos.push([ini, fim]);
    ini = fim;
  }
  return blocos;
};

// O Whisper costuma "inventar" frases em trechos sem fala; tira as mais conhecidas e repetições
const INVENCOES = [
  /legendas?\s+(pela|por|da)\s+comunidade(\s+(da\s+)?amara(\.org)?)?\.?/gi,
  /legendado\s+por[^.]*\.?/gi,
  /tradu[çc][ãa]o\s+e\s+legendas?[^.]*\.?/gi,
  /amara\.org/gi,
  /obrigad[oa]\s+por\s+assistir[^.]*\.?/gi,
  /inscreva-se\s+no\s+(nosso\s+)?canal[^.]*\.?/gi,
  /até\s+a\s+próxima[!.]?$/gi
];
const limpar = texto => {
  let t = texto;
  INVENCOES.forEach(r => { t = t.replace(r, ' '); });
  const frases = t.split(/(?<=[.!?])\s+/).map(f => f.trim()).filter(Boolean);
  const saida = [];
  let repetidas = 0;
  for (const f of frases) {
    if (saida.length && f.toLowerCase() === saida[saida.length - 1].toLowerCase()) {
      if (++repetidas >= 2) continue;   // a mesma frase 3+ vezes seguidas = repetição inventada
    } else repetidas = 0;
    saida.push(f);
  }
  return saida.join(' ').replace(/\s{2,}/g, ' ').trim();
};

const arquivos = {};
const aoBaixar = p => {
  if (p.status !== 'progress' || !p.total) return;
  arquivos[p.file] = { carregado: p.loaded, total: p.total };
  const lista = Object.values(arquivos);
  const total = lista.reduce((s, a) => s + a.total, 0);
  const feito = lista.reduce((s, a) => s + a.carregado, 0);
  postMessage({ tipo: 'baixando', pct: Math.min(100, Math.round((feito / total) * 100)) });
};

let reconhecedor = null;   // { asr, gpu }

const carregar = async forcarCpu => {
  if (reconhecedor && !(forcarCpu && reconhecedor.gpu)) return reconhecedor;
  reconhecedor = null;
  let gpu = false;
  if (!forcarCpu && self.navigator?.gpu) {
    try { gpu = !!(await self.navigator.gpu.requestAdapter()); } catch (_) { gpu = false; }
  }
  const criar = (dispositivo, dtype) => pipeline('automatic-speech-recognition', MODELO, {
    device: dispositivo, dtype, progress_callback: aoBaixar
  });
  try {
    if (!gpu) throw new Error('sem gpu');
    reconhecedor = { asr: await criar('webgpu', { encoder_model: 'fp32', decoder_model_merged: 'q4' }), gpu: true };
  } catch (_) {
    reconhecedor = { asr: await criar('wasm', { encoder_model: 'fp32', decoder_model_merged: 'q8' }), gpu: false };
  }
  return reconhecedor;
};

const transcrever = async (pcm, forcarCpu) => {
  const { asr, gpu } = await carregar(forcarCpu);
  const blocos = segmentar(pcm);
  const partes = [];
  try {
    for (let i = 0; i < blocos.length; i++) {
      postMessage({ tipo: 'transcrevendo', atual: i + 1, total: blocos.length });
      const [ini, fim] = blocos[i];
      if (rms(pcm, ini, fim) < SILENCIO) continue;
      const r = await asr(pcm.subarray(ini, fim), { language: 'portuguese', task: 'transcribe' });
      const t = limpar(r.text || '');
      if (t) partes.push(t);
    }
  } catch (e) {
    if (gpu) return transcrever(pcm, true);   // a placa de vídeo falhou: tenta de novo sem ela
    throw e;
  }
  return partes.join(' ').trim();
};

onmessage = async ({ data }) => {
  try {
    postMessage({ tipo: 'pronto', texto: await transcrever(data.audio, false) });
  } catch (e) {
    reconhecedor = null;
    postMessage({ tipo: 'erro', mensagem: e?.message || String(e) });
  }
};
