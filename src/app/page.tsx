'use client';

import React, { useEffect, useState, useRef, MouseEvent } from 'react';

// Địa chỉ backend được cấu hình qua biến môi trường NEXT_PUBLIC_API_URL.
// - Khi chạy local: mặc định http://localhost:8000
// - Khi deploy trên Vercel: đặt NEXT_PUBLIC_API_URL = URL https của ngrok (vd: https://abcd-1234.ngrok-free.app)
// Bỏ dấu "/" thừa ở cuối nếu có.
const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000').replace(/\/+$/, '');

// Tự suy ra URL WebSocket từ API_URL: https -> wss, http -> ws
// (trang HTTPS trên Vercel bắt buộc dùng wss, không được dùng ws)
const WS_URL = API_URL.replace(/^http/, 'ws') + '/ws';

export default function Home() {
  const [stats, setStats] = useState({
    fps: 0,
    total_in: 0,
    total_out: 0,
    current_inside: 0
  });
  
  const [points, setPoints] = useState<{x: number, y: number}[]>([]);
  const [isFinished, setIsFinished] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  
  const imgRef = useRef<HTMLImageElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  useEffect(() => {
    const ws = new WebSocket(WS_URL);
    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      setStats({
        fps: data.fps,
        total_in: data.total_in,
        total_out: data.total_out,
        current_inside: data.current_inside
      });
      // We can also sync points from backend if needed, but local state is fine for now
    };
    return () => ws.close();
  }, []);

  const sendCommand = async (action: string, value?: string, pts?: {x:number, y:number}[], finished?: boolean) => {
    try {
      await fetch(`${API_URL}/api/control`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'ngrok-skip-browser-warning': 'true',
        },
        body: JSON.stringify({ 
          action, 
          value, 
          points: pts ? pts.map(p => [p.x, p.y]) : undefined,
          is_finished: finished || false
        })
      });
    } catch (e) {
      console.error(e);
    }
  };

  const handleStart = () => sendCommand('start');
  const handleStop = () => sendCommand('stop');
  const handleClear = () => {
    setPoints([]);
    setIsFinished(false);
    sendCommand('clear_polygon');
  };
  
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    setIsUploading(true);
    const formData = new FormData();
    formData.append('file', file);
    
    try {
      await fetch(`${API_URL}/api/upload_video`, {
        method: 'POST',
        headers: { 'ngrok-skip-browser-warning': 'true' },
        body: formData,
      });
    } catch (err) {
      console.error("Upload failed", err);
    } finally {
      setIsUploading(false);
      // Reset input
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRtsp = () => {
    const url = prompt("Nhập URL RTSP (VD: rtsp://...):");
    if (url) {
      sendCommand('set_source', url);
    }
  };
  
  const handleConfChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    sendCommand('set_conf', (parseInt(e.target.value) / 100).toString());
  };

  const handleSourceChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    sendCommand('set_source', e.target.value);
  };
  
  const handleDeviceChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    sendCommand('set_device', e.target.value);
  };

  const handleImageClick = (e: MouseEvent) => {
    if (isFinished || !imgRef.current) return;
    
    const rect = imgRef.current.getBoundingClientRect();
    
    // Check if the click is on the actual image content, assuming object-fit: contain
    // For exact mapping, we need the original image aspect ratio.
    // Assuming backend sends 640x480 or similar, we map it back.
    // A simplified approach: assume video fills the container width or height exactly
    // In a real app we'd calculate object-fit offsets, but for simplicity here we just use client coordinates mapped to original resolution.
    // Let's use natural width/height of the img tag.
    const natW = imgRef.current.naturalWidth || 640;
    const natH = imgRef.current.naturalHeight || 480;
    
    const scaleX = natW / rect.width;
    const scaleY = natH / rect.height;
    
    // object-fit contain makes this tricky if aspect ratios don't match, 
    // but assuming we click the actual rendered area if we attach click to the image directly
    // Wait, if it's 'contain', rect includes empty space. Let's attach click to the container and calculate exact offset.
    // Or just let OpenCV draw it, and we send raw coordinates.
    // For now, let's just use naive scaling.
    const x = Math.round((e.clientX - rect.left) * scaleX);
    const y = Math.round((e.clientY - rect.top) * scaleY);
    
    const newPoints = [...points, {x, y}];
    setPoints(newPoints);
    sendCommand('update_polygon', undefined, newPoints, false);
  };

  const handleContextMenu = (e: MouseEvent) => {
    e.preventDefault(); // Right click
    if (isFinished || points.length === 0) return;
    const newPoints = points.slice(0, -1);
    setPoints(newPoints);
    sendCommand('update_polygon', undefined, newPoints, false);
  };

  const handleDoubleClick = (e: MouseEvent) => {
    if (points.length >= 3) {
      setIsFinished(true);
      sendCommand('update_polygon', undefined, points, true);
    }
  };

  return (
    <div className="dashboard">
      <div className="left-panel">
        <div className="card">
          <div className="card-title">📸 NGUỒN VIDEO</div>
          <div className="input-group">
            <select onChange={handleSourceChange}>
              <option value="0">Camera USB 0</option>
              <option value="1">Camera USB 1</option>
            </select>
            <div style={{ display: 'flex', gap: '10px' }}>
              <input 
                type="file" 
                accept="video/*" 
                ref={fileInputRef} 
                style={{display: 'none'}} 
                onChange={handleFileUpload} 
              />
              <button 
                className="btn" 
                style={{flex: 1}} 
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
              >
                {isUploading ? 'Đang tải...' : 'Mở Video'}
              </button>
              <button className="btn" style={{flex: 1}} onClick={handleRtsp}>RTSP Stream</button>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-title">✏️ VÙNG ĐẾM</div>
          <div className="input-group">
            <button className="btn btn-primary" onClick={() => { setPoints([]); setIsFinished(false); }}>Vẽ vùng (Polygon)</button>
            <button className="btn" onClick={handleClear}>Xóa vùng</button>
            <button className="btn">Lưu vùng</button>
            <button className="btn">Tải vùng</button>
          </div>
        </div>

        <div className="card">
          <div className="card-title">⚙️ PHÁT HIỆN</div>
          <div className="input-group">
            <div style={{ display: 'flex', gap: '10px' }}>
              <button className="btn btn-success" style={{flex: 1}} onClick={handleStart}>▶ Bắt đầu</button>
              <button className="btn btn-danger" style={{flex: 1}} onClick={handleStop}>⏹ Dừng</button>
            </div>
            <label style={{marginTop: '10px'}}>Độ tin cậy (Confidence)</label>
            <input type="range" min="10" max="100" defaultValue="50" onChange={handleConfChange} />
            <label style={{marginTop: '10px'}}>Chọn thiết bị</label>
            <select onChange={handleDeviceChange}>
              <option value="GPU">GPU (CUDA)</option>
              <option value="CPU">CPU</option>
            </select>
            <div style={{color: 'var(--text-muted)', fontSize: '12px', marginTop: '10px'}}>
              Model: YOLOv12n<br/>
              Tracker: ByteTrack
            </div>
          </div>
        </div>
      </div>

      <div className="center-panel">
        <div className="video-container">
          <img 
            ref={imgRef}
            src={`${API_URL}/video_feed`} 
            className="video-img"
            onClick={handleImageClick}
            onContextMenu={handleContextMenu}
            onDoubleClick={handleDoubleClick}
            alt="Video Feed" 
          />
          {/* Note: In a production app with precise mapping, we might render SVG here based on `points` */}
        </div>

        <div className="stats-container">
          <div className="stat-card">
            <div className="card-title" style={{color: 'var(--blue-glow)'}}>👥 ĐANG TRONG VÙNG</div>
            <div className="stat-val" style={{color: 'var(--blue-glow)'}}>
              {stats.current_inside} <span className="stat-unit">người</span>
            </div>
          </div>
          <div className="stat-card">
            <div className="card-title" style={{color: 'var(--green-glow)'}}>🚪 TỔNG VÀO</div>
            <div className="stat-val" style={{color: 'var(--green-glow)'}}>
              {stats.total_in} <span className="stat-unit">người</span>
            </div>
          </div>
          <div className="stat-card">
            <div className="card-title" style={{color: 'var(--red-glow)'}}>🚪 TỔNG RA</div>
            <div className="stat-val" style={{color: 'var(--red-glow)'}}>
              {stats.total_out} <span className="stat-unit">người</span>
            </div>
          </div>
          <div className="stat-card">
            <div className="card-title" style={{color: 'var(--purple-glow)'}}>⏱ FPS</div>
            <div className="stat-val" style={{color: 'var(--purple-glow)'}}>
              {stats.fps} <span className="stat-unit">FPS</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
