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
        this.updateUserProfile();
        
        this.loadStreams();

        this.room.updatePresence({
            watching: null,
            isStreaming: false,
            streamId: null,
            streamTitle: null,
        });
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
        });

        document.getElementById('fontSize').addEventListener('input', (e) => {
            document.getElementById('fontSizeValue').textContent = e.target.value + 'px';
        });

        // Stream controls
        document.getElementById('startStreamBtn').addEventListener('click', () => this.startStream());
        document.getElementById('stopStreamBtn').addEventListener('click', () => this.stopStream());

        // Chat
        document.getElementById('chatInput').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.sendChat();
        });

        // User profile
        this.updateUserProfile();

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
        const streams = this.room.roomState.streams ? Object.values(this.room.roomState.streams).filter(s => s) : [];

        if (streams.length === 0) {
            streamsGrid.innerHTML = `
                <div class="empty-state" style="grid-column: 1/-1">
                    <div class="empty-icon">🎥</div>
                    <h3>No live streams</h3>
                    <p>Be the first to start streaming!</p>
                </div>
            `;
            return;
        }

        streamsGrid.innerHTML = streams.map(stream => `
            <div class="stream-card" onclick="app.joinStream('${stream.id}')">
                <div class="stream-preview live">
                    <span class="live-badge">LIVE</span>
                    <div class="ascii-demo">
                        ${this.generateASCIIPreview(stream.title)}
                    </div>
                </div>
                <div class="stream-info">
                    <h3 class="stream-title">${stream.title}</h3>
                    <div class="stream-meta">
                        <span>${stream.streamer}</span>
                        <span id="viewers-${stream.id}">${this.getViewerCount(stream.id)} watching</span>
                    </div>
                </div>
            </div>
        `).join('');
    }

    getViewerCount(streamId) {
        if (!this.room.presence) return 0;
        return Object.values(this.room.presence).filter(p => p && p.watching === streamId).length;
    }

    generateASCIIPreview(title) {
        return `<div style="font-family: monospace; color: #00ff88; font-size: 10px; line-height: 1; text-align: center; white-space: pre;">
╭────────────────╮
│      ▄██▄      │
│    ▄██████▄    │
│   ██████████   │
│   ██████████   │
│    ▀██████▀    │
│      ▀██▀      │
╰────────────────╯
</div>`;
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
            const streamsUpdate = {...this.room.roomState.streams};
            streamsUpdate[streamId] = {
                id: streamId,
                title,
                description,
                streamer: this.room.peers[this.room.clientId]?.username || 'User',
                viewers: 0,
                started: Date.now()
            };

            this.room.updateRoomState({
                streams: streamsUpdate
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
        
        try {
            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                throw new Error('Media devices not supported');
            }

            const constraints = {
                video: {
                    width: 320,
                    height: 240,
                    frameRate: 15
                },
                audio: false
            };

            switch (source) {
                case 'screen':
                    if (navigator.mediaDevices.getDisplayMedia) {
                        stream = await navigator.mediaDevices.getDisplayMedia({
                            video: { width: 640, height: 360 }
                        });
                    } else {
                        throw new Error('Screen capture not supported');
                    }
                    break;
                case 'custom':
                case 'camera':
                default:
                    stream = await navigator.mediaDevices.getUserMedia(constraints);
            }
        } catch (error) {
            console.error('Failed to access media:', error);
            // Fallback to demo stream with placeholder video
            stream = this.createDemoMediaStream();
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

    createDemoMediaStream() {
        // Create a canvas-based demo stream for testing
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        const stream = canvas.captureStream(15);
        
        setInterval(() => {
            ctx.fillStyle = '#000';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            
            const time = Date.now() / 1000;
            const circles = 3;
            for (let i = 0; i < circles; i++) {
                ctx.beginPath();
                ctx.arc(
                    Math.sin(time + i) * 50 + 160,
                    Math.cos(time + i) * 50 + 120,
                    20 + Math.sin(time * 2 + i) * 10,
                    0,
                    Math.PI * 2
                );
                ctx.fillStyle = `hsl(${i * 120 + (time * 50) % 360}, 70%, 50%)`;
                ctx.fill();
            }
        }, 1000 / 15);
        
        return stream;
    }

    createASCIICanvas() {
        const updateASCII = () => {
            if (!this.isStreaming) return;
            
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
        const streamsUpdate = {...this.room.roomState.streams};
        streamsUpdate[this.currentStreamId] = null;
        this.room.updateRoomState({
            streams: streamsUpdate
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

    handleRoomUpdate(state) {
        this.loadStreams();
    }

    handlePresenceUpdate(presence) {
        // Update viewer counts for all streams on browse page
        const streams = this.room.roomState.streams ? Object.values(this.room.roomState.streams).filter(s => s) : [];
        streams.forEach(stream => {
            const viewerCountEl = document.getElementById(`viewers-${stream.id}`);
            if(viewerCountEl) {
                viewerCountEl.textContent = `${this.getViewerCount(stream.id)} watching`;
            }
        });
        
        // Update viewer count in modal if open
        const modal = document.getElementById('streamModal');
        if (modal.style.display === 'block') {
            const myPresence = this.room.presence[this.room.clientId];
            if (myPresence && myPresence.watching) {
                 const viewers = this.getViewerCount(myPresence.watching);
                 document.getElementById('viewerCount').textContent = viewers;
            }
        }
    }

    updateUserProfile() {
        const userInfo = this.room.peers[this.room.clientId];
        if (userInfo) {
            const username = userInfo.username || 'User';
            const avatarUrl = userInfo.avatarUrl;
            
            // Header user info
            document.getElementById('username').textContent = username;
            const headerAvatar = document.getElementById('headerAvatar');
            if (avatarUrl) {
                headerAvatar.innerHTML = `<img src="${avatarUrl}" alt="${username}'s avatar">`;
            } else {
                headerAvatar.innerHTML = `<span id="userInitial">${username?.[0]?.toUpperCase() || '?'}</span>`;
            }
            
            // Profile tab info
            document.getElementById('profileUsername').textContent = username;
            const profileAvatarContainer = document.getElementById('profileAvatarContainer');
             if (avatarUrl) {
                profileAvatarContainer.innerHTML = `<img src="${avatarUrl}" alt="${username}'s avatar">`;
            } else {
                profileAvatarContainer.innerHTML = `<span id="profileInitial">${username?.[0]?.toUpperCase() || '?'}</span>`;
            }
        }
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