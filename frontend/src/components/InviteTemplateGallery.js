import React, { useState, useMemo } from 'react';
import { Card, Row, Col, Button, Tag, Space, Typography, Input, Select } from 'antd';
import { BgColorsOutlined, SearchOutlined } from '@ant-design/icons';
import './InviteTemplateGallery.css';

const { Title, Paragraph } = Typography;

const InviteTemplateGallery = ({
  templates = [],
  onSelect = () => {},
  onStartBlank = () => {},
  defaultEventType = 'all',
  allowBlankCanvas = false,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedEventType, setSelectedEventType] = useState(defaultEventType || 'all');
  const [selectedStyle, setSelectedStyle] = useState('all');
  const [selectedLanguage, setSelectedLanguage] = useState('all');

  const filteredTemplates = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return templates.filter((t) => {
      const matchesSearch =
        !query ||
        String(t.name || '').toLowerCase().includes(query) ||
        String(t.description || '').toLowerCase().includes(query) ||
        String(t.eventType || '').toLowerCase().includes(query);

      const templateEventType = String(t.eventType || t.category || '').toLowerCase();
      const matchesEventType =
        selectedEventType === 'all' ||
        !templateEventType ||
        templateEventType.includes(String(selectedEventType).toLowerCase());

      const matchesStyle =
        selectedStyle === 'all' ||
        String(t.ornamentStyle || '').toLowerCase() === selectedStyle ||
        String(t.templateEngine || '').toLowerCase() === selectedStyle;

      const templateLang = String(t.language || 'all').toLowerCase();
      const matchesLanguage =
        selectedLanguage === 'all' ||
        templateLang === 'all' ||
        templateLang.includes(selectedLanguage);

      return matchesSearch && matchesEventType && matchesStyle && matchesLanguage;
    });
  }, [templates, searchTerm, selectedEventType, selectedStyle, selectedLanguage]);

  return (
    <div className="template-gallery-container">
      <div className="gallery-header">
        <div>
          <Title level={3} className="gallery-title">Choose a Dynamic Invitation Template</Title>
          <Paragraph className="gallery-subtitle">
            Pick a ready-made design, fill in your event details once, and generate personalized PDFs for every guest.
          </Paragraph>
        </div>
        {allowBlankCanvas && (
          <Button
            type="dashed"
            size="large"
            onClick={onStartBlank}
            className="start-blank-btn"
          >
            ✦ Internal: Blank Canvas
          </Button>
        )}
      </div>

      {/* Filter Toolbar */}
      <div className="gallery-toolbar">
        <Input
          prefix={<SearchOutlined style={{ color: 'rgba(255,255,255,0.45)' }} />}
          placeholder="Search templates..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="gallery-search"
        />

        <Select
          value={selectedEventType}
          onChange={setSelectedEventType}
          className="gallery-filter"
          options={[
            { value: 'all', label: 'All Events' },
            { value: 'wedding', label: 'Wedding' },
            { value: 'engagement', label: 'Engagement / Nischitartham' },
            { value: 'haldi', label: 'Haldi / Sangeet' },
            { value: 'housewarming', label: 'Housewarming / Gruhapravesam' },
            { value: 'birthday', label: 'Birthday' },
            { value: 'naming', label: 'Naming Ceremony' },
            { value: 'corporate', label: 'Corporate' },
          ]}
        />

        <Select
          value={selectedStyle}
          onChange={setSelectedStyle}
          className="gallery-filter"
          options={[
            { value: 'all', label: 'All Styles' },
            { value: 'traditional', label: 'Traditional' },
            { value: 'modern', label: 'Modern' },
            { value: 'classic', label: 'Classic' },
            { value: 'floral', label: 'Floral' },
          ]}
        />

        <Select
          value={selectedLanguage}
          onChange={setSelectedLanguage}
          className="gallery-filter"
          options={[
            { value: 'all', label: 'All Languages' },
            { value: 'en', label: 'English' },
            { value: 'te', label: 'Telugu' },
            { value: 'bilingual', label: 'Bilingual (EN + TE)' },
          ]}
        />
      </div>

      {/* Grid of Templates */}
      {filteredTemplates.length > 0 ? (
        <Row gutter={[20, 20]} className="gallery-grid">
          {filteredTemplates.map((template) => {
            const preview = template.preview || {};
            const colors = [
              preview.background || '#ffffff',
              preview.accent || '#d4af37',
              preview.frame || '#4b2e16',
            ].filter(Boolean);

            return (
              <Col xs={24} sm={12} md={8} lg={6} key={template.key}>
                <Card 
                  hoverable
                  className="template-card"
                  cover={
                    <div className="template-preview-wrapper">
                      {template.previewImageUrl ? (
                        <img 
                          alt={template.name} 
                          src={template.previewImageUrl} 
                          className="template-preview-img"
                        />
                      ) : (
                        <div 
                          className="template-preview-fallback"
                          style={{
                            background: `linear-gradient(135deg, ${preview.background || '#151113'} 0%, ${preview.accent || '#2d2529'} 100%)`
                          }}
                        >
                          <span className="fallback-text">{template.name}</span>
                        </div>
                      )}
                      
                      {/* Hover Overlay */}
                      <div className="template-overlay">
                        <Button 
                          type="primary" 
                          size="middle"
                          onClick={() => onSelect(template)}
                          className="use-template-btn"
                        >
                          Use Template
                        </Button>
                      </div>
                    </div>
                  }
                >
                  <div className="template-card-meta">
                    <div className="template-meta-header">
                      <h4 className="template-name">{template.name}</h4>
                      {template.ornamentStyle && (
                        <Tag className="template-tag">
                          {template.ornamentStyle}
                        </Tag>
                      )}
                    </div>
                    
                    <Paragraph className="template-desc" ellipsis={{ rows: 2 }}>
                      {template.description || 'No description provided.'}
                    </Paragraph>

                    {/* Color Palette Dots */}
                    <div className="template-palette">
                      <span className="palette-label">Colors:</span>
                      <Space size={4}>
                        {colors.map((color, idx) => (
                          <span 
                            key={idx}
                            className="color-dot"
                            style={{ backgroundColor: color }}
                            title={color}
                          />
                        ))}
                      </Space>
                    </div>
                  </div>
                </Card>
              </Col>
            );
          })}
        </Row>
      ) : (
        <div className="gallery-empty">
          <BgColorsOutlined className="empty-icon" />
          <h3>No Templates Found</h3>
          <p>Try adjusting your search filters or start with a blank canvas.</p>
        </div>
      )}
    </div>
  );
};

export default InviteTemplateGallery;
