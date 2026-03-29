// View Elements
const listView = document.getElementById('list-view');
const editorView = document.getElementById('editor-view');
const processingOverlay = document.getElementById('processing-overlay');
const processingStatus = document.getElementById('processing-status');
const progressBarFill = document.getElementById('progress-bar-fill');

// List Controls
const newNoteBtn = document.getElementById('new-note-btn');
const notesList = document.getElementById('notes-list');
const emptyState = document.getElementById('empty-state');

// Editor Controls
const backBtn = document.getElementById('back-btn');
const deleteNoteBtn = document.getElementById('delete-note-btn');
const mergeFilesBtn = document.getElementById('merge-files-btn');
const noteTitleInput = document.getElementById('note-title-input');
const noteDatetime = document.getElementById('note-datetime');

// Recording Controls
const startBtn = document.getElementById('start-btn');
const stopBtn = document.getElementById('stop-btn');
const copyBtn = document.getElementById('copy-btn');
const downloadBtn = document.getElementById('download-btn');
const shareBtn = document.getElementById('share-btn');
const darkModeBtn = document.getElementById('dark-mode-btn');

const darkOverlay = document.getElementById('dark-overlay');
const exitDarkBtn = document.getElementById('exit-dark-btn');
const darkStatusText = document.getElementById('dark-status-text');
const darkVisualizerCanvas = document.getElementById('dark-visualizer-canvas');
const transcriptionText = document.getElementById('transcription-text');
const statusText = document.getElementById('status-text');
const visualizerCanvas = document.getElementById('visualizer-canvas');
const folderFilesList = document.getElementById('folder-files-list');
const currentRecordingWrapper = document.getElementById('current-recording-wrapper');

// App State
let notes = [];
let currentNoteId = null;
let isRecording = false;
let wakeLock = null;
let recordingStartTime = 0;
let mediaRecorder = null;
let audioChunks = [];
let autoChunkTimer = null;
const CHUNK_DURATION_MS = 600000; // 10 minutes

// Worker Setup
const worker = new Worker('worker.js', { type: 'module' });
let isWorkerReady = false;

// Audio DB (IndexedDB)
const AudioDB = {
    dbName: 'AudioStorageV2',
    dbVersion: 1,
    storeName: 'blobs',
    async open() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(this.dbName, this.dbVersion);
            request.onerror = () => reject(request.error);
            request.onsuccess = () => resolve(request.result);
            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains(this.storeName)) {
                    db.createObjectStore(this.storeName);
                }
            };
        });
    },
    async save(id, blob) {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(this.storeName, 'readwrite');
            const store = transaction.objectStore(this.storeName);
            const request = store.put(blob, id);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    },
    async get(id) {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(this.storeName, 'readonly');
            const store = transaction.objectStore(this.storeName);
            const request = store.get(id);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    },
    async delete(id) {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(this.storeName, 'readwrite');
            const store = transaction.objectStore(this.storeName);
            const request = store.delete(id);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }
};

// Initialization
document.addEventListener('DOMContentLoaded', () => {
    loadNotes();
    renderNotes();
    
    // Service Worker Registration
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').catch(console.error);
    }
});

// Worker Message Handling
worker.onmessage = async (e) => {
    const data = e.data;
    switch (data.status) {
        case 'loading':
            processingOverlay.classList.remove('hidden');
            processingStatus.textContent = data.message;
            break;
        case 'progress':
            progressBarFill.style.width = `${data.progress}%`;
            break;
        case 'ready':
            isWorkerReady = true;
            processingOverlay.classList.add('hidden');
            break;
        case 'processing':
            processingOverlay.classList.remove('hidden');
            processingStatus.textContent = 'AIが音声を解析しています... (1分につき数秒〜数十秒)';
            progressBarFill.style.width = '100%';
            break;
        case 'info':
            processingStatus.textContent = data.message;
            break;
        case 'success':
            processingOverlay.classList.add('hidden');
            console.log('Transcription Success:', data.text);
            handleTranscriptionSuccess(data.id, data.text);
            break;
        case 'error':
            processingOverlay.classList.add('hidden');
            console.error('Worker Error:', data.message);
            alert("AI解析エラー: " + data.message);
            break;
    }
};

async function handleTranscriptionSuccess(fileId, text) {
    const note = notes.find(n => String(n.id) === String(currentNoteId));
    if (note) {
        const file = note.files.find(f => String(f.id) === String(fileId));
        if (file) {
            file.text = text || '(解析できませんでした)';
            saveNotes();
            updateAutoTitle(note);
            renderFolderFiles();
        }
    }
}

// Storage Logic
function loadNotes() {
    const saved = localStorage.getItem('voiceNotesV2');
    if (saved) {
        notes = JSON.parse(saved);
        notes.sort((a, b) => b.updatedAt - a.updatedAt);
    }
}

function saveNotes() {
    localStorage.setItem('voiceNotesV2', JSON.stringify(notes));
}

function renderNotes() {
    notesList.innerHTML = '';
    if (notes.length === 0) {
        emptyState.classList.remove('hidden');
    } else {
        emptyState.classList.add('hidden');
        notes.forEach(note => {
            const card = document.createElement('div');
            card.classList.add('note-card');
            const dateStr = new Date(note.createdAt).toLocaleString('ja-JP', { 
                year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute:'2-digit'
            });

            card.innerHTML = `
                <h3>${note.title || '無題のフォルダ'}</h3>
                <div class="preview">${note.files && note.files.length > 0 ? note.files[note.files.length - 1].text : 'メモなし'}</div>
                <div class="date">${dateStr}</div>
            `;
            card.addEventListener('click', () => openNote(note.id));
            notesList.appendChild(card);
        });
    }
}

function createNote() {
    const now = Date.now();
    const newNote = {
        id: now.toString(),
        title: '新規フォルダ',
        files: [],
        createdAt: now,
        updatedAt: now,
        autoGeneratedTitle: true
    };
    notes.unshift(newNote);
    saveNotes();
    openNote(newNote.id);
}

function openNote(id) {
    currentNoteId = id;
    const note = notes.find(n => n.id === id);
    if (!note) return;

    noteTitleInput.value = note.title;
    renderFolderFiles();
    
    const dateStr = new Date(note.createdAt).toLocaleString('ja-JP', { 
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute:'2-digit'
    });
    noteDatetime.textContent = `作成日時: ${dateStr}`;

    listView.classList.remove('active');
    listView.classList.add('hidden');
    editorView.classList.remove('hidden');
    editorView.classList.add('active');
}

function closeNote() {
    if (isRecording) stopRecording();
    currentNoteId = null;
    renderNotes();
    editorView.classList.remove('active');
    editorView.classList.add('hidden');
    listView.classList.remove('hidden');
    listView.classList.add('active');
}

function renderFolderFiles() {
    folderFilesList.innerHTML = '';
    const note = notes.find(n => n.id === currentNoteId);
    if (!note || !note.files) return;
    
    note.files.forEach((file, index) => {
        const fileRow = document.createElement('div');
        fileRow.classList.add('file-row');
        
        const dateStr = new Date(file.createdAt).toLocaleString('ja-JP', { 
            year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute:'2-digit', second:'2-digit'
        });
        
        let durationStr = file.durationMs ? `${Math.floor(file.durationMs / 60000)}分${Math.floor((file.durationMs % 60000) / 1000)}秒` : "";
        
        fileRow.innerHTML = `
            <div class="file-header-row">
                <span class="file-date">ファイル ${index + 1} (${dateStr}) ${durationStr}</span>
                <div class="file-actions">
                    <button class="btn outline sm play-audio" data-id="${file.id}">再生 🔊</button>
                    <button class="btn outline sm share-audio" data-id="${file.id}">共有 📤</button>
                    <button class="btn outline sm copy-file" data-id="${file.id}">コピー</button>
                    <button class="btn outline sm danger delete-file" data-id="${file.id}">削除</button>
                </div>
            </div>
            <div class="file-content">${file.text || '解析中...'}</div>
        `;
        folderFilesList.appendChild(fileRow);
    });

    // Event Bindings
    bindFileActions(note);
}

function bindFileActions(note) {
    document.querySelectorAll('.play-audio').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const id = e.currentTarget.dataset.id;
            const file = note.files.find(f => String(f.id) === id);
            if (file && file.audioId) {
                const blob = await AudioDB.get(file.audioId);
                const url = URL.createObjectURL(blob);
                const audio = document.getElementById('global-audio-player');
                audio.src = url;
                audio.play();
                const origText = e.currentTarget.textContent;
                e.currentTarget.textContent = '再生中...';
                audio.onended = () => {
                    e.currentTarget.textContent = origText;
                    URL.revokeObjectURL(url);
                };
            }
        });
    });

    document.querySelectorAll('.share-audio').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const id = e.currentTarget.dataset.id;
            const file = note.files.find(f => String(f.id) === id);
            if (file && file.audioId) {
                const blob = await AudioDB.get(file.audioId);
                const audioFile = new File([blob], `audio_${id}.webm`, { type: 'audio/webm' });
                if (navigator.share) {
                    await navigator.share({ files: [audioFile], title: '音声データ' });
                } else {
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `voice_${id}.webm`;
                    a.click();
                }
            }
        });
    });

    document.querySelectorAll('.copy-file').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const id = e.currentTarget.dataset.id;
            const file = note.files.find(f => String(f.id) === id);
            if (file) {
                navigator.clipboard.writeText(file.text);
                const orig = btn.textContent;
                btn.textContent = '完了';
                setTimeout(() => btn.textContent = orig, 1500);
            }
        });
    });

    document.querySelectorAll('.delete-file').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            if (confirm('このファイルを削除しますか？')) {
                const id = e.currentTarget.dataset.id;
                const fileIndex = note.files.findIndex(f => String(f.id) === id);
                if (fileIndex > -1) {
                    const file = note.files[fileIndex];
                    if (file.audioId) await AudioDB.delete(file.audioId);
                    note.files.splice(fileIndex, 1);
                    saveNotes();
                    renderFolderFiles();
                }
            }
        });
    });
}

function updateAutoTitle(note) {
    if (!note.autoGeneratedTitle) return;
    const allText = note.files.map(f => f.text).join(' ').trim();
    if (allText) {
        let newTitle = allText.substring(0, 30).replace(/\n/g, ' ');
        if (allText.length > 30) newTitle += '...';
        note.title = newTitle;
        noteTitleInput.value = newTitle;
        saveNotes();
    }
}

// Recording Logic
async function startRecording() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    mediaRecorder = new MediaRecorder(stream);
    audioChunks = [];
    
    mediaRecorder.ondataavailable = e => { if (e.data.size > 0) audioChunks.push(e.data); };
    
    isRecording = true;
    recordingStartTime = Date.now();
    currentRecordingWrapper.classList.remove('hidden');
    updateUIState();
    
    mediaRecorder.start(1000); // 1秒ごとにデータを蓄積し、WebMのヘッダー不備を防ぐ
    startVisualizer(stream);

    autoChunkTimer = setTimeout(() => {
        if (isRecording) { stopRecording(); setTimeout(startRecording, 500); }
    }, CHUNK_DURATION_MS);

    if ('wakeLock' in navigator) {
        wakeLock = await navigator.wakeLock.request('screen').catch(() => null);
    }
}

async function stopRecording() {
    if (!isRecording) return;
    isRecording = false;
    if (autoChunkTimer) clearTimeout(autoChunkTimer);
    if (wakeLock) { await wakeLock.release(); wakeLock = null; }

    const durationMs = Date.now() - recordingStartTime;
    const activeNoteId = currentNoteId;

    const recorder = mediaRecorder;
    const chunks = [...audioChunks];
    
    recorder.onstop = async () => {
        const audioBlob = new Blob(chunks, { type: 'audio/webm' });
        const audioId = `audio_${Date.now()}`;
        const fileId = Date.now() + Math.random();
        
        const note = notes.find(n => n.id === activeNoteId);
        if (note) {
            note.files.push({
                id: fileId,
                text: '', // Analysis will update this
                audioId: audioId,
                createdAt: Date.now(),
                durationMs: durationMs
            });
            await AudioDB.save(audioId, audioBlob);
            saveNotes();
            renderFolderFiles();
            
            // Trigger AI Transcription
            transcribeAudio(audioBlob, fileId);
        }
    };
    recorder.stop();
    recorder.stream.getTracks().forEach(t => t.stop());
    
    currentRecordingWrapper.classList.add('hidden');
    updateUIState();
}

async function transcribeAudio(blob, fileId) {
    if (!blob || blob.size < 1000) {
        console.warn('Audio blob too small or empty');
        handleTranscriptionSuccess(fileId, '(音声が短すぎるか、録音されていませんでした)');
        return;
    }

    try {
        processingOverlay.classList.remove('hidden');
        processingStatus.textContent = '音声データを変換中...';
        
        const audioContext = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
        if (audioContext.state === 'suspended') await audioContext.resume();
        
        const arrayBuffer = await blob.arrayBuffer();
        
        // Android Chrome等でdecodeAudioDataが失敗する場合に備える
        const audioBuffer = await audioContext.decodeAudioData(arrayBuffer).catch(e => {
            console.error('Audio Decode Error details:', e);
            throw new Error("音声データの読み込みに失敗しました（形式エラー: " + (e.message || "デコード失敗") + "）。");
        });
        
        let audioData = audioBuffer.getChannelData(0);
        worker.postMessage({ audio: audioData, id: fileId });
    } catch (err) {
        console.error('Transcription Preparation Error:', err);
        alert(err.message);
        processingOverlay.classList.add('hidden');
        handleTranscriptionSuccess(fileId, '(文字おこしエラー: 音声データの解析に失敗しました)');
    }
}

function updateUIState() {
    startBtn.disabled = isRecording;
    stopBtn.disabled = !isRecording;
    if (isRecording) {
        statusText.textContent = '録音中...';
    } else {
        statusText.textContent = '解析待ち';
    }
}

// Visualizer
let animationId = null;
function startVisualizer(stream) {
    const audioContent = new AudioContext();
    const source = audioContent.createMediaStreamSource(stream);
    const analyzer = audioContent.createAnalyser();
    analyzer.fftSize = 256;
    source.connect(analyzer);
    
    const bufferLength = analyzer.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    const ctx = visualizerCanvas.getContext('2d');
    const darkCtx = darkVisualizerCanvas.getContext('2d');

    const draw = () => {
        animationId = requestAnimationFrame(draw);
        analyzer.getByteFrequencyData(dataArray);
        
        [ctx, darkCtx].forEach(c => {
            if (!c) return;
            c.clearRect(0, 0, c.canvas.width, c.canvas.height);
            c.fillStyle = '#6366f1';
            const barWidth = (c.canvas.width / bufferLength) * 2.5;
            let x = 0;
            for(let i = 0; i < bufferLength; i++) {
                const barHeight = dataArray[i] / 4;
                c.fillRect(x, c.canvas.height - barHeight, barWidth, barHeight);
                x += barWidth + 1;
            }
        });
    };
    draw();
}

// Global Event Listeners
newNoteBtn.addEventListener('click', createNote);
backBtn.addEventListener('click', closeNote);

deleteNoteBtn.addEventListener('click', async () => {
    if (confirm('このフォルダ内のすべてのデータを削除しますか？')) {
        const index = notes.findIndex(n => n.id === currentNoteId);
        if (index > -1) {
            const note = notes[index];
            for (const file of note.files) {
                if (file.audioId) await AudioDB.delete(file.audioId);
            }
            notes.splice(index, 1);
            saveNotes();
            closeNote();
        }
    }
});

startBtn.addEventListener('click', startRecording);
stopBtn.addEventListener('click', stopRecording);
noteTitleInput.addEventListener('input', () => {
    const note = notes.find(n => n.id === currentNoteId);
    if (note) {
        note.title = noteTitleInput.value;
        note.autoGeneratedTitle = false;
        saveNotes();
    }
});

darkModeBtn.addEventListener('click', () => darkOverlay.classList.remove('hidden'));
exitDarkBtn.addEventListener('click', () => darkOverlay.classList.add('hidden'));

shareBtn.addEventListener('click', async () => {
    const note = notes.find(n => n.id === currentNoteId);
    if (!note) return;
    const allText = note.files.map(f => f.text).join('\n\n');
    await navigator.share({ title: note.title, text: allText });
});

copyBtn.addEventListener('click', () => {
    const note = notes.find(n => n.id === currentNoteId);
    const allText = note.files.map(f => f.text).join('\n\n');
    navigator.clipboard.writeText(allText);
    alert('コピーしました');
});

downloadBtn.addEventListener('click', () => {
    const note = notes.find(n => n.id === currentNoteId);
    const allText = note.files.map(f => f.text).join('\n\n');
    const blob = new Blob([allText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${note.title}.txt`;
    a.click();
});
