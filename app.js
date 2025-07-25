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
        this.currentStreamId = null; // The ID of the stream this client is broadcasting
        this.currentViewingStreamId = null; // The ID of the stream this client is watching
        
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

        // Modal and Chat controls
        document.getElementById('closeViewerBtn').addEventListener('click', () => this.closeViewer());
        document.getElementById('sendChatBtn').addEventListener('click', () => this.sendChat());
        document.getElementById('chatInput').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.sendChat();
        });

        // User profile
        this.updateUserProfile();

        // Central message handler
        this.room.onmessage = (event) => {
            const data = event.data;
            if (!this.currentViewingStreamId || data.streamId !== this.currentViewingStreamId) {
                return;
            }

            switch (data.type) {
                case 'asciiData':
                    const asciiContainer = document.getElementById('asciiContainer');
                    asciiContainer.textContent = data.data;
                    break;
                case 'chat':
                    this.addChatMessage(data);
                    break;
            }
        };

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

    loadStreams() {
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
            <div class="stream-card" data-stream-id="${stream.id}">
                <div class="stream-preview live">
                    <span class="live-badge">LIVE</span>
                    <div class="ascii-demo" style="font-family: monospace; color: #00ff88; font-size: 10px; line-height: 1.1; text-align: center; white-space: pre; padding: 1rem; overflow: hidden;">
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

        // Add event listeners programmatically
        document.querySelectorAll('.stream-card').forEach(card => {
            card.addEventListener('click', () => {
                this.joinStream(card.dataset.streamId);
            });
        });
    }

    getViewerCount(streamId) {
        if (!this.room.presence) return 0;
        return Object.values(this.room.presence).filter(p => p && p.watching === streamId).length;
    }

    generateASCIIPreview(title) {
        // Simple ASCII art, can be expanded
        const art = `
  .::.
 '::::'
   ::
   ::
   ::
   ..
        `;
        return art.trim();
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
            const streamerUsername = this.room.peers[this.room.clientId]?.username || 'User';

            const streamsUpdate = {...(this.room.roomState.streams || {})};
            streamsUpdate[streamId] = {
                id: streamId,
                title,
                description,
                streamer: streamerUsername,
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
            this.startASCIIGenerationLoop();
            
            // Update UI
            document.getElementById('startStreamBtn').classList.add('hidden');
            document.getElementById('stopStreamBtn').classList.remove('hidden');
            
            this.showTab('browse');

        } catch (error) {
            console.error('Failed to start stream:', error);
            alert(`Failed to access camera/screen. Please ensure you've granted permissions. Error: ${error.message}`);
        }
    }

    async getMediaStream(source) {
        if (!navigator.mediaDevices) {
            throw new Error('Media devices not supported on this browser.');
        }

        let stream;
        const videoConstraints = {
            width: { ideal: 320 },
            height: { ideal: 240 },
            frameRate: { ideal: 15 }
        };

        try {
            switch (source) {
                case 'screen':
                    if (!navigator.mediaDevices.getDisplayMedia) {
                        throw new Error('Screen capture not supported on this browser.');
                    }
                    stream = await navigator.mediaDevices.getDisplayMedia({ video: videoConstraints });
                    break;
                case 'camera':
                default:
                     if (!navigator.mediaDevices.getUserMedia) {
                        throw new Error('Camera access not supported on this browser.');
                    }
                    stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints });
            }
        } catch (error) {
            console.error('Failed to access media, creating demo stream:', error);
            stream = this.createDemoMediaStream();
        }

        this.mediaStream = stream;
        this.video = document.createElement('video');
        this.video.srcObject = stream;
        this.video.muted = true; // prevent local audio feedback
        this.video.play();
        
        this.canvas = document.createElement('canvas');
        this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });

        // Wait for video to have dimensions
        return new Promise((resolve) => {
            this.video.onloadedmetadata = () => {
                this.canvas.width = this.video.videoWidth;
                this.canvas.height = this.video.videoHeight;
                resolve();
            };
        });
    }

    createDemoMediaStream() {
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 240;
        const ctx = canvas.getContext('2d');
        const stream = canvas.captureStream(15);
        
        const draw = () => {
            ctx.fillStyle = '#000';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            
            const time = Date.now() / 1000;
            const circles = 5;
            for (let i = 0; i < circles; i++) {
                ctx.beginPath();
                const radius = 10 + Math.sin(time * 2 + i) * 8;
                ctx.arc(
                    canvas.width / 2 + Math.sin(time + i) * (canvas.width / 3),
                    canvas.height / 2 + Math.cos(time + i * 1.5) * (canvas.height / 3),
                    radius,
                    0,
                    Math.PI * 2
                );
                ctx.fillStyle = `hsl(${(i * 72 + time * 30) % 360}, 80%, 60%)`;
                ctx.fill();
            }
        };
        setInterval(draw, 1000 / 15);
        
        return stream;
    }

    startASCIIGenerationLoop() {
        const updateASCII = () => {
            if (!this.isStreaming || !this.video || !this.ctx) {
                this.animationId = null;
                return;
            };
            
            this.ctx.drawImage(this.video, 0, 0, this.canvas.width, this.canvas.height);
            const imageData = this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height);
            const ascii = this.imageDataToASCII(imageData);
            
            this.room.send({
                type: 'asciiData',
                streamId: this.currentStreamId,
                data: ascii
            });
            
            this.animationId = requestAnimationFrame(updateASCII);
        };
        
        if (this.animationId) cancelAnimationFrame(this.animationId);
        this.animationId = requestAnimationFrame(updateASCII);
    }

    imageDataToASCII(imageData) {
        const density = parseInt(document.getElementById('asciiDensity').value, 10);
        const chars = document.getElementById('asciiChars').value;
        
        const width = imageData.width;
        const height = imageData.height;
        // Map density (20-100) to pixel skip (e.g., 10-2)
        const step = Math.floor(12 - (density / 10));
        
        let ascii = '';
        
        for (let y = 0; y < height; y += step) {
            for (let x = 0; x < width; x += (step / 2)) { // Adjust for character aspect ratio
                const i = (y * width + x) * 4;
                const r = imageData.data[i];
                const g = imageData.data[i + 1];
                const b = imageData.data[i + 2];
                const avg = (r + g + b) / 3;
                
                const charIndex = Math.floor((avg / 255) * (chars.length - 1));
                ascii += chars.charAt(charIndex);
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

        if(this.currentStreamId) {
            const streamsUpdate = {...this.room.roomState.streams};
            streamsUpdate[this.currentStreamId] = null;
            this.room.updateRoomState({
                streams: streamsUpdate
            });
        }
        
        this.room.updatePresence({
            isStreaming: false,
            streamId: null,
            streamTitle: null
        });

        document.getElementById('startStreamBtn').classList.remove('hidden');
        document.getElementById('stopStreamBtn').classList.add('hidden');
        
        this.currentStreamId = null;
    }

    joinStream(streamId) {
        const stream = this.room.roomState.streams?.[streamId];
        if (!stream) {
            alert("Stream not found or has ended.");
            return;
        }

        this.currentViewingStreamId = streamId;

        document.getElementById('viewerTitle').textContent = stream.title;
        document.getElementById('streamerName').textContent = stream.streamer;
        document.getElementById('streamModal').style.display = 'block';
        document.getElementById('asciiContainer').textContent = 'Connecting to stream...';
        document.getElementById('chatMessages').innerHTML = '';
        
        this.room.updatePresence({
            watching: streamId
        });
        
        const myUsername = this.room.peers[this.room.clientId]?.username || 'Guest';
        this.room.send({
            type: 'chat',
            streamId,
            message: `${myUsername} joined the stream.`,
            system: true
        });
    }

    closeViewer() {
        document.getElementById('streamModal').style.display = 'none';
        
        const myUsername = this.room.peers[this.room.clientId]?.username || 'Guest';
        if (this.currentViewingStreamId) {
             this.room.send({
                type: 'chat',
                streamId: this.currentViewingStreamId,
                message: `${myUsername} left the stream.`,
                system: true
            });
        }
        
        this.currentViewingStreamId = null;
        this.room.updatePresence({ watching: null });
    }

    sendChat() {
        const input = document.getElementById('chatInput');
        const message = input.value.trim();
        
        if (!message || !this.currentViewingStreamId) return;

        this.room.send({
            type: 'chat',
            streamId: this.currentViewingStreamId,
            message,
            username: this.room.peers[this.room.clientId]?.username || 'User'
        });

        input.value = '';
    }

    addChatMessage(data) {
        const chatMessages = document.getElementById('chatMessages');
        const messageEl = document.createElement('div');
        messageEl.classList.add('chat-message');
        
        if (data.system) {
            messageEl.classList.add('system');
            messageEl.innerHTML = `<span class="message-text">${data.message}</span>`;
        } else {
            messageEl.innerHTML = `
                <span class="message-author">${data.username}:</span>
                <span class="message-text">${data.message}</span>
            `;
        }
        
        chatMessages.appendChild(messageEl);
        chatMessages.scrollTop = chatMessages.scrollHeight; // Auto-scroll
    }

    generateStreamId() {
        return `stream_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }

    handleRoomUpdate(state) {
        this.loadStreams();
    }

    handlePresenceUpdate(presence) {
        Object.keys(this.room.roomState.streams || {}).forEach(streamId => {
            const stream = this.room.roomState.streams[streamId];
            if (!stream) return;
            const viewerCountEl = document.getElementById(`viewers-${stream.id}`);
            if(viewerCountEl) {
                viewerCountEl.textContent = `${this.getViewerCount(stream.id)} watching`;
            }
        });
        
        if (this.currentViewingStreamId) {
            const viewers = this.getViewerCount(this.currentViewingStreamId);
            document.getElementById('viewerCount').textContent = viewers;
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

// Expose to window for debugging and simple inline calls if needed in the future
window.app = app;