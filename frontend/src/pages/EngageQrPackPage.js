import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Button, Spin, message } from 'antd';
import { PrinterOutlined, ArrowLeftOutlined } from '@ant-design/icons';
import { engagementService } from '../services/engagementService';

const EngageQrPackPage = () => {
  const { eventId } = useParams();
  const [pack, setPack] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await engagementService.getQrPack(eventId, window.location.origin);
        setPack(res);
      } catch (err) {
        message.error(err?.response?.data?.message || 'Unable to generate QR kit');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [eventId]);

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '80vh' }}>
        <Spin size="large" tip="Generating print-ready QR posters..." />
      </div>
    );
  }

  if (!pack) return null;

  return (
    <div style={{ padding: 24, background: '#f5f5f5', minHeight: '100vh' }}>
      <style>{`
        @media print {
          .no-print { display: none !important; }
          body, html { background: #fff !important; }
          .qr-grid { display: grid !important; grid-template-columns: repeat(2, 1fr) !important; gap: 18px !important; }
          .qr-poster-card { break-inside: avoid; page-break-inside: avoid; box-shadow: none !important; border: 2px solid #7f1d1d !important; }
        }
        .qr-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
          gap: 20px;
          max-width: 1120px;
          margin: 0 auto;
        }
        .qr-poster-card {
          background: #fff;
          border: 2px solid #d97706;
          border-radius: 18px;
          padding: 20px 18px;
          text-align: center;
          box-shadow: 0 8px 24px rgba(0,0,0,0.08);
        }
      `}</style>

      <div
        className="no-print"
        style={{
          maxWidth: 1120,
          margin: '0 auto 20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div>
          <Link to={`/events/${eventId}/control-panel`}>
            <Button icon={<ArrowLeftOutlined />}>Back to Control Panel</Button>
          </Link>
          <h2 style={{ margin: '10px 0 0' }}>Printable A4 Venue QR Kit — {pack.event.title}</h2>
          <p style={{ margin: 0, color: '#666' }}>
            {pack.cards.length} ready-to-print posters (Join Hub, AI Photos, Wi-Fi, Meme Traps &amp; Treasure Hunt)
          </p>
        </div>
        <Button type="primary" size="large" icon={<PrinterOutlined />} onClick={() => window.print()}>
          Print / Save as PDF
        </Button>
      </div>

      <div className="qr-grid">
        {pack.cards.map((card) => (
          <div key={card.id} className="qr-poster-card">
            <div
              style={{
                display: 'inline-block',
                fontFamily: 'ui-monospace, monospace',
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: '0.08em',
                padding: '3px 10px',
                borderRadius: 999,
                background: '#fef3c7',
                color: '#7f1d1d',
                border: '1px solid #f59e0b',
                marginBottom: 8,
              }}
            >
              {card.category}
            </div>
            <h3 style={{ margin: '0 0 6px', fontSize: 18, color: '#27070d' }}>{card.title}</h3>
            <p style={{ margin: '0 0 12px', fontSize: 13, color: '#5c1420', fontWeight: 600, minHeight: 34 }}>
              &ldquo;{card.hook}&rdquo;
            </p>
            <img
              src={card.qrDataUrl}
              alt={card.title}
              style={{ width: 200, height: 200, margin: '0 auto', display: 'block' }}
            />
            <div
              style={{
                marginTop: 10,
                fontFamily: 'ui-monospace, monospace',
                fontSize: 12,
                fontWeight: 700,
                color: '#7f1d1d',
              }}
            >
              {card.badge}
            </div>
            <div style={{ marginTop: 4, fontSize: 10, color: '#888' }}>{pack.event.title} • Vedika 360</div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default EngageQrPackPage;
