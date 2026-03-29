import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2';

// ネットワークからのダウンロードを許可
env.allowLocalModels = false;

let transcriber = null;

// モデルの初期化
async function init() {
    if (transcriber) return;
    
    self.postMessage({ status: 'loading', message: 'AIモデルを読み込み中...' });
    
    try {
        transcriber = await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny', {
            progress_callback: (p) => {
                self.postMessage({ status: 'progress', progress: p.progress });
            }
        });
        self.postMessage({ status: 'ready', message: '準備完了' });
    } catch (e) {
        self.postMessage({ status: 'error', message: 'モデルの読み込みに失敗しました: ' + e.message });
    }
}

// 音声データの受信と解析
self.onmessage = async (e) => {
    const { audio, id } = e.data;
    
    if (!transcriber) await init();
    
    self.postMessage({ status: 'processing', id });
    self.postMessage({ status: 'info', message: 'AIモデルが解析を開始しました...' });
    
    try {
        const start = performance.now();
        // 推論開始の通知
        const output = await transcriber(audio, {
            chunk_length_s: 30,
            stride_length_s: 5,
            language: 'japanese',
            task: 'transcribe',
            return_timestamps: false,
        });
        const end = performance.now();
        
        self.postMessage({ status: 'info', message: '解析完了。データを整形中...' });
        
        self.postMessage({ 
            status: 'success', 
            id, 
            text: output.text,
            duration: (end - start) / 1000
        });
    } catch (error) {
        self.postMessage({ status: 'error', id, message: error.message });
    }
};

init();
