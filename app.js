import { WebsimSocket } from './websim.js';

class ASCIIStream {
    constructor() {
        this.room = new WebsimSocket();
        this.isStreaming = false;
        this.mediaStream = null;
        this.video = null;
        this.canvas = null;
        this.ctx = null;
        this.animationId = null;
        
        this.init();
    }

    async init() {
        await this.room.initialize();
        this.setupEventListeners();
        
        // Set up user profile
        const { username } = this.room.peers[this.room.clientId] || {};
        document.getElementById('userInitial').textContent = username?.[0]?.toUpperCase() || '?';
        document.getElementById('username').textContent = username || 'Guest';
        
        this.loadStreams();
    }

    setupEventListeners() {
        // Tab switching
        document.querySelectorAll('.nav-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const tab = btn.dataset.tab;
                this.showTab(tab);
            });
        });

        // Stream settings
        document.getElementById('asciiDensity').addEventListener('input', (e) => {
            document.getElementById('densityValue').textContent = e.target.value;
            if (this.canvas) this.updateASCII();
        });

        document.getElementById('fontSize').addEventListener('input', (e) => {
            document.getElementById('fontSizeValue').textContent = e.target.value + 'px';
            if (this.canvas) this.updateASCII();
        });

        // Stream controls
        document.getElementById('startStreamBtn').addEventListener('click', () => this.startStream());
        document.getElementById('stopStreamBtn').addEventListener('click', () => this.stopStream());

        // Chat
        document.getElementById('chatInput').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.sendChat();
        });

        // Socket.io room events
        this.room.subscribeRoomState((state) => {
            this.handleRoomUpdate(state);
        });

        this.room.subscribePresence((presence) => {
            this.handlePresenceUpdate(presence);
        });
    }

    showTab(tabName) {
        document.querySelectorAll('.tab-content').forEach(tab => tab.classList.remove('active'));
        document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.remove('active'));
        
        document.getElementById(`${tabName}Tab`).classList.add('active');
        document.querySelector(`[data-tab="${tabName}"]`).classList.add('active');
    }

    async loadStreams() {
        const streamsGrid = document.getElementById('streamsGrid');
        
        // Load live streams from room state
        const liveStreams = Object.values(this.room.roomState.streams || {});
        
        if (liveStreams.length === 0) {
            streamsGrid.innerHTML = `
                <div class="empty-state" style="grid-column: 1/-1">
                    <div class="empty-icon">🎥</div>
                    <h3>No live streams right now</h3>
                    <p>Be the first to start streaming real-time ASCII art!</p>
                </div>
            `;
            return;
        }

        streamsGrid.innerHTML = liveStreams.map(stream => `
            <div class="stream-card" onclick="app.joinStream('${stream.id}')">
                <div class="stream-preview live">
                    <span class="live-badge">LIVE</span>
                    <div class="ascii-demo">
                        ${generateASCIIPreview(stream.title)}
                    </div>
                </div>
                <div class="stream-info">
                    <h3 class="stream-title">${stream.title}</h3>
                    <div class="stream-meta">
                        <span>${stream.streamer}</span>
                        <span>${stream.viewers || 0} watching</span>
                    </div>
                </div>
            </div>
        `).join('');
    }

    async startStream() {
        const title = document.getElementById('streamTitle').value || 'Untitled Stream';
        const description = document.getElementById('streamDescription').value;
        const source = document.getElementById('streamSource').value;

        try {
            // Get media based on source
            await this.getMediaStream(source);

            // Create stream in room state
            const streamId = this.generateStreamId();
            this.room.updateRoomState({
                streams: {
                    [streamId]: {
                        id: streamId,
                        title,
                        description,
                        streamer: this.room.peers[this.room.clientId]?.username || 'User',
                        viewers: 0,
                        started: Date.now()
                    }
                }
            });

            // Update presence to show streaming
            this.room.updatePresence({
                isStreaming: true,
                streamId,
                streamTitle: title
            });

            this.isStreaming = true;
            this.currentStreamId = streamId;
            
            // Start ASCII generation
            this.startASCII();
            
            // Update UI
            document.getElementById('startStreamBtn').classList.add('hidden');
            document.getElementById('stopStreamBtn').classList.remove('hidden');
            
            this.showTab('browse');
            this.loadStreams();

        } catch (error) {
            console.error('Failed to start stream:', error);
            alert('Failed to access camera/screen');
        }
    }

    async getMediaStream(source) {
        let stream;
        
        switch (source) {
            case 'camera':
                stream = await navigator.mediaDevices.getUserMedia({ 
                    video: { width: 640, height: 360, frameRate: 30 }
                });
                break;
            case 'screen':
                stream = await navigator.mediaDevices.getDisplayMedia({ 
                    video: { width: 640, height: 360, frameRate: 15 }
                });
                break;
            default:
                stream = await navigator.mediaDevices.getUserMedia({ 
                    video: { width: 640, height: 360, frameRate: 30 }
                });
        }

        this.mediaStream = stream;
        this.video = document.createElement('video');
        this.video.srcObject = stream;
        this.video.play();
        
        // Create hidden canvas for processing
        this.canvas = document.createElement('canvas');
        this.canvas.width = 640;
        this.canvas.height = 360;
        this.ctx = this.canvas.getContext('2d');

        // Create ASCII canvas preview
        this.createASCIICanvas();
    }

    createASCIICanvas() {
        const asciiCanvas = document.createElement('canvas');
        const asciiCtx = asciiCanvas.getContext('2d');
        
        const updateASCII = () => {
            if (!this.isStreaming) return;
            
            asciiCtx.clearRect(0, 0, asciiCanvas.width, asciiCanvas.height);
            
            // Draw video frame to hidden canvas
            if (this.video && this.ctx) {
                this.ctx.drawImage(this.video, 0, 0, this.canvas.width, this.canvas.height);
                
                // Convert to ASCII
                const imageData = this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height);
                const ascii = this.imageDataToASCII(imageData);
                
                // Broadcast ASCII to all peers
                this.room.send({
                    type: 'asciiData',
                    streamId: this.currentStreamId,
                    data: ascii,
                    timestamp: Date.now()
                });
            }
            
            this.animationId = requestAnimationFrame(updateASCII);
        };
        
        updateASCII();
    }

    imageDataToASCII(imageData) {
        const density = document.getElementById('asciiDensity').value;
        const chars = document.getElementById('asciiChars').value;
        const fontSize = document.getElementById('fontSize').value;
        
        const width = imageData.width;
        const height = imageData.height;
        const step = Math.max(1, Math.floor(density / 10));
        
        let ascii = '';
        
        for (let y = 0; y < height; y += step) {
            for (let x = 0; x < width; x += step) {
                const idx = (y * width + x) * 4;
                const avg = (imageData.data[idx] + imageData.data[idx + 1] + imageData.data[idx + 2]) / 3;
                const brightness = avg / 255;
                const charIndex = Math.floor(brightness * (chars.length - 1));
                ascii += chars[charIndex];
            }
            ascii += '\n';
        }
        
        return ascii;
    }

    stopStream() {
        this.isStreaming = false;
        
        if (this.mediaStream) {
            this.mediaStream.getTracks().forEach(track => track.stop());
            this.mediaStream = null;
        }
        
        if (this.animationId) {
            cancelAnimationFrame(this.animationId);
            this.animationId = null;
        }

        // Remove stream from room state
        this.room.updateRoomState({
            streams: {
                [this.currentStreamId]: null
            }
        });

        // Update presence
        this.room.updatePresence({
            isStreaming: false,
            streamId: null,
            streamTitle: null
        });

        // Reset UI
        document.getElementById('startStreamBtn').classList.remove('hidden');
        document.getElementById('stopStreamBtn').classList.add('hidden');
        
        this.currentStreamId = null;
        this.loadStreams();
    }

    joinStream(streamId) {
        const stream = this.room.roomState.streams?.[streamId];
        if (!stream) return;

        document.getElementById('viewerTitle').textContent = stream.title;
        document.getElementById('streamerName').textContent = stream.streamer;
        document.getElementById('streamModal').style.display = 'block';
        
        // Join stream presence
        this.room.updatePresence({
            watching: streamId
        });

        // Listen for ASCII updates
        this.room.onmessage = (event) => {
            if (event.data.type === 'asciiData' && event.data.streamId === streamId) {
                document.getElementById('asciiContainer').innerHTML = `<div style="font-family: 'JetBrains Mono', monospace; line-height: 1; font-size: 12px;">${event.data.data}</div>`;
            }
        };

        // Send chat join message
        this.room.send({
            type: 'chat',
            streamId,
            message: `User joined the stream`,
            system: true
        });
    }

    sendChat() {
        const input = document.getElementById('chatInput');
        const message = input.value.trim();
        
        if (!message || !this.currentStreamId) return;

        this.room.send({
            type: 'chat',
            streamId: this.currentStreamId,
            message,
            username: this.room.peers[this.room.clientId]?.username || 'User'
        });

        input.value = '';
    }

    generateStreamId() {
        return `stream_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }

    generateASCIIPreview(title) {
        const lines = [
            '╭─────────────────╮',
            '│                 │',
            '│  ' + title.padEnd(14).substr(0,14) + '  │',
            '│                 │',
            '╰─────────────────╯'
        ];
        return lines.join('\n');
    }

    handleRoomUpdate(state) {
        if (state.streams) {
            this.loadStreams();
        }
    }

    handlePresenceUpdate(presence) {
        // Update viewer counts based on who's watching what
        const viewers = Object.values(presence).filter(p => p.watching === this.currentStreamId).length;
        document.getElementById('viewerCount').textContent = viewers;
    }
}

// Initialize app
const app = new ASCIIStream();

// Global functions for onclick handlers
window.app = app;
window.showTab = (tab) => app.showTab(tab);
window.closeViewer = () => {
    document.getElementById('streamModal').style.display = 'none';
    app.room.updatePresence({ watching: null });
};

