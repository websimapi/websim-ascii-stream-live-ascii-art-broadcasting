// Mock websim socket implementation for browser compatibility
class WebsimSocket {
    constructor() {
        this.clientId = Math.random().toString(36).substr(2, 9);
        this.roomState = {};
        this.presence = {};
        this.peers = {};
    }

    async initialize() {
        // Mock initialization
        this.presence[this.clientId] = {
            username: 'Streamer' + Math.floor(Math.random() * 1000),
            avatarUrl: `https://ui-avatars.com/api/?name=${this.clientId}&background=0dff88&color=000`,
            isStreaming: false
        };
        
        this.peers[this.clientId] = {
            username: this.presence[this.clientId].username,
            avatarUrl: this.presence[this.clientId].avatarUrl
        };
        
        return this;
    }

    updateRoomState(state) {
        this.roomState = { ...this.roomState, ...state };
        // Remove null entries
        Object.keys(state).forEach(key => {
            if (state[key] === null) {
                delete this.roomState[key];
            }
        });
    }

    updatePresence(data) {
        this.presence[this.clientId] = { ...this.presence[this.clientId], ...data };
    }

    subscribeRoomState(callback) {
        // In a real implementation, this would subscribe to updates
        setInterval(() => callback(this.roomState), 1000);
    }

    subscribePresence(callback) {
        // In a real implementation, this would subscribe to presence updates
        setInterval(() => callback(this.presence), 1000);
    }

    send(data) {
        // Mock send - in real implementation this would broadcast
        console.log('Broadcasted:', data);
    }

    subscribePresenceUpdateRequests() {
        // Mock implementation
    }

    requestPresenceUpdate() {
        // Mock implementation
    }

    onmessage = null;
}

// Export for module usage
export { WebsimSocket };
window.WebsimSocket = WebsimSocket;

