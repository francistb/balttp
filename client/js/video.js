// Small WebRTC mesh: every player sends their canvas to every other player (and to TV viewers).
// Signalling goes over the room WebSocket; the newcomer always initiates, so there is no offer glare.
export class VideoMesh {
  constructor({ send, ice, stream, onTrack, onDrop }) {
    this.send = send;           // (to, data) => void
    this.ice = ice;
    this.stream = stream;       // local MediaStream or null (receive only)
    this.onTrack = onTrack;     // (peerId, MediaStream) => void
    this.onDrop = onDrop;       // (peerId) => void
    this.peers = new Map();     // id -> { pc, queued: [] }
  }

  _make(id) {
    this.drop(id, true);
    const pc = new RTCPeerConnection({ iceServers: this.ice });
    const entry = { pc, queued: [] };
    this.peers.set(id, entry);
    pc.onicecandidate = e => { if (e.candidate) this.send(id, { candidate: e.candidate }); };
    pc.ontrack = e => this.onTrack(id, e.streams[0] || new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      if (['failed', 'closed'].includes(pc.connectionState) && this.peers.get(id) === entry) this.drop(id);
    };
    return entry;
  }

  _addLocal(pc) {
    if (!this.stream) return;
    for (const t of this.stream.getTracks()) pc.addTrack(t, this.stream);
  }

  _limit(pc) {
    // Thumbnails are small: keep the bandwidth modest so a full room still works on home uplinks.
    for (const s of pc.getSenders()) {
      if (!s.track) continue;
      const p = s.getParameters();
      p.encodings = p.encodings?.length ? p.encodings : [{}];
      p.encodings[0].maxBitrate = 250_000;
      p.encodings[0].maxFramerate = 15;
      p.encodings[0].scaleResolutionDownBy = 2;
      s.setParameters(p).catch(() => {});
    }
  }

  async connect(id) {
    const { pc } = this._make(id);
    if (this.stream) this._addLocal(pc);
    else pc.addTransceiver('video', { direction: 'recvonly' });
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this._limit(pc);
    this.send(id, { sdp: pc.localDescription });
  }

  async handle(from, data) {
    if (data.sdp?.type === 'offer') {
      const { pc, queued } = this._make(from);
      await pc.setRemoteDescription(data.sdp);
      this._addLocal(pc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this._limit(pc);
      this.send(from, { sdp: pc.localDescription });
      for (const c of queued.splice(0)) await pc.addIceCandidate(c).catch(() => {});
      return;
    }
    const entry = this.peers.get(from);
    if (!entry) return;
    if (data.sdp?.type === 'answer') {
      await entry.pc.setRemoteDescription(data.sdp);
      for (const c of entry.queued.splice(0)) await entry.pc.addIceCandidate(c).catch(() => {});
    } else if (data.candidate) {
      if (entry.pc.remoteDescription) await entry.pc.addIceCandidate(data.candidate).catch(() => {});
      else entry.queued.push(data.candidate);
    }
  }

  drop(id, silent = false) {
    const e = this.peers.get(id);
    if (!e) return;
    this.peers.delete(id);
    try { e.pc.close(); } catch { /* already closed */ }
    if (!silent) this.onDrop(id);
  }

  close() { [...this.peers.keys()].forEach(id => this.drop(id)); }
}
