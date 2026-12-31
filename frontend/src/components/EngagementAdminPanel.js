import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Card,
  Tabs,
  Button,
  Tag,
  Space,
  Select,
  Input,
  List,
  Empty,
  Row,
  Col,
  Statistic,
  Spin,
  Popconfirm,
  message,
} from 'antd';
import {
  CheckOutlined,
  CloseOutlined,
  QrcodeOutlined,
  DesktopOutlined,
  RocketOutlined,
  TrophyOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import { engagementService } from '../services/engagementService';
import { formatElapsed } from '../utils/engageHelpers';

const EngagementAdminPanel = ({ eventId, eventSlug }) => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [wifiName, setWifiName] = useState('');
  const [wifiPassword, setWifiPassword] = useState('');
  const [newPoll, setNewPoll] = useState({ title: '', optionA: '', optionB: '' });

  const loadDashboard = useCallback(async () => {
    try {
      const res = await engagementService.getManageDashboard(eventId);
      setData(res);
      setWifiName(res.config?.wifiName || '');
      setWifiPassword(res.config?.wifiPassword || '');
    } catch (err) {
      message.error(err?.response?.data?.message || 'Unable to load Live Engagement panel');
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    if (eventId) loadDashboard();
  }, [eventId, loadDashboard]);

  const handleSwitchFlavor = async (flavor, resetSpots = false) => {
    setSaving(true);
    try {
      const res = await engagementService.bootstrap(eventId, { flavor, resetSpots });
      setData(res);
      message.success(`Switched flavor pack to ${flavor}`);
    } catch (err) {
      message.error(err?.response?.data?.message || 'Failed to update pack');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveWifi = async () => {
    setSaving(true);
    try {
      await engagementService.updateConfig(eventId, { wifiName, wifiPassword });
      message.success('Wi-Fi QR settings saved!');
      loadDashboard();
    } catch (err) {
      message.error('Could not save Wi-Fi config');
    } finally {
      setSaving(false);
    }
  };

  const handleModerate = async (postId, status) => {
    try {
      await engagementService.moderatePost(eventId, postId, status);
      message.success(`Post ${status}`);
      loadDashboard();
    } catch {
      message.error('Moderation update failed');
    }
  };

  const handleScreenControl = async (screenMode, activeSlide) => {
    try {
      await engagementService.updateScreen(eventId, { screenMode, activeSlide });
      message.success(`LED Screen updated → ${screenMode}${activeSlide ? ` (${activeSlide})` : ''}`);
      loadDashboard();
    } catch {
      message.error('Could not update screen');
    }
  };

  const handleFinale = async (stage) => {
    try {
      await engagementService.triggerFinale(eventId, stage);
      message.success(
        stage === 'countdown'
          ? '3-2-1 Finale Countdown LIVE on LED Screen!'
          : stage === 'revealed'
          ? 'Winners revealed on LED Screen!'
          : 'Screen returned to live rotation.'
      );
      loadDashboard();
    } catch {
      message.error('Finale action failed');
    }
  };

  const handleCreatePoll = async () => {
    if (!newPoll.title.trim() || !newPoll.optionA.trim() || !newPoll.optionB.trim()) {
      message.warning('Fill in poll title and both options');
      return;
    }
    try {
      await engagementService.createPoll(eventId, { ...newPoll, status: 'open' });
      setNewPoll({ title: '', optionA: '', optionB: '' });
      message.success('Live poll launched!');
      loadDashboard();
    } catch {
      message.error('Could not create poll');
    }
  };

  const handlePollUpdate = async (pollId, payload) => {
    try {
      await engagementService.updatePoll(eventId, pollId, payload);
      message.success('Poll updated!');
      loadDashboard();
    } catch (err) {
      message.error(err?.response?.data?.message || 'Poll update failed');
    }
  };

  if (loading) {
    return (
      <Card style={{ marginTop: 16, textAlign: 'center', padding: 24 }}>
        <Spin />
      </Card>
    );
  }

  if (!data) return null;

  const slug = eventSlug || data.event?.slug;
  const pendingCount = data.wallPosts?.pending?.length || 0;

  return (
    <Card
      style={{ marginTop: 16, borderRadius: 12, borderColor: '#f59e0b' }}
      title={
        <Space wrap>
          <span>🎮 Live Engagement &amp; LED Screen Suite</span>
          <Tag color="gold">{data.config.flavor}</Tag>
          {pendingCount > 0 ? <Tag color="red">{pendingCount} pending review</Tag> : null}
        </Space>
      }
      extra={
        <Space wrap>
          <Link to={`/public/${slug}/play`} target="_blank">
            <Button icon={<RocketOutlined />}>Guest Hub</Button>
          </Link>
          <Link to={`/public/${slug}/screen`} target="_blank">
            <Button type="primary" icon={<DesktopOutlined />}>Open LED Screen</Button>
          </Link>
          <Link to={`/events/${eventId}/qr-pack`}>
            <Button icon={<QrcodeOutlined />}>Print QR Kit</Button>
          </Link>
        </Space>
      }
    >
      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        <Col xs={12} sm={6}>
          <Statistic title="Live Players" value={data.analytics.totalPlayers} />
        </Col>
        <Col xs={12} sm={6}>
          <Statistic title="QR Scans" value={data.analytics.totalScans} />
        </Col>
        <Col xs={12} sm={6}>
          <Statistic title="Hunt Finishers" value={data.analytics.huntFinishers} />
        </Col>
        <Col xs={12} sm={6}>
          <Statistic
            title="Avg Food Rating"
            value={data.analytics.avgFoodRating ?? '—'}
            suffix={data.analytics.avgFoodRating ? '★' : ''}
          />
        </Col>
      </Row>

      <Tabs
        defaultActiveKey="moderation"
        items={[
          {
            key: 'moderation',
            label: `Moderation (${pendingCount})`,
            children: (
              <>
                {pendingCount === 0 ? (
                  <Empty description="No pending posts — all clear! Only approved items appear on the LED screen." />
                ) : (
                  <List
                    dataSource={data.wallPosts.pending}
                    renderItem={(post) => (
                      <List.Item
                        actions={[
                          <Button
                            key="ok"
                            type="primary"
                            size="small"
                            icon={<CheckOutlined />}
                            onClick={() => handleModerate(post.id, 'approved')}
                          >
                            Approve
                          </Button>,
                          <Button
                            key="no"
                            danger
                            size="small"
                            icon={<CloseOutlined />}
                            onClick={() => handleModerate(post.id, 'rejected')}
                          >
                            Reject
                          </Button>,
                        ]}
                      >
                        <List.Item.Meta
                          title={
                            <Space>
                              <Tag color="volcano">{post.postType}</Tag>
                              <Tag>{post.priority}</Tag>
                              <span>{post.title}</span>
                            </Space>
                          }
                          description={`${post.body || ''} — by ${post.authorName}`}
                        />
                      </List.Item>
                    )}
                  />
                )}
              </>
            ),
          },
          {
            key: 'screen',
            label: 'Screen Remote & Finale',
            children: (
              <Space direction="vertical" style={{ width: '100%' }} size="middle">
                <div>
                  <div style={{ fontWeight: 600, marginBottom: 8 }}>Control Live 16:9 LED Screen</div>
                  <Space wrap>
                    <Button
                      type={data.config.screenMode === 'auto' ? 'primary' : 'default'}
                      onClick={() => handleScreenControl('auto', 'analytics')}
                    >
                      Auto-Cycle All
                    </Button>
                    <Button onClick={() => handleScreenControl('pinned', 'analytics')}>Pin Crowd Pulse</Button>
                    <Button onClick={() => handleScreenControl('pinned', 'hunt')}>Pin Hunt Board</Button>
                    <Button onClick={() => handleScreenControl('pinned', 'polls')}>Pin Live Polls</Button>
                    <Button onClick={() => handleScreenControl('pinned', 'wall')}>Pin Live Wall</Button>
                  </Space>
                </div>

                <Card
                  size="small"
                  style={{ background: '#fffbeb', borderColor: '#f59e0b' }}
                  title={
                    <span>
                      <TrophyOutlined style={{ color: '#d97706', marginRight: 6 }} />
                      Grand Finale Winner Reveal
                    </span>
                  }
                >
                  <Space wrap>
                    <Button type="primary" danger onClick={() => handleFinale('countdown')}>
                      Start 3-2-1 Countdown
                    </Button>
                    <Button type="primary" onClick={() => handleFinale('revealed')}>
                      Reveal Winners Now!
                    </Button>
                    <Button onClick={() => handleFinale('idle')}>Back to Normal Rotation</Button>
                  </Space>
                  {data.leaderboards?.huntTop?.[0] ? (
                    <div style={{ marginTop: 10, fontSize: 13 }}>
                      Current #1 Hunt: <strong>{data.leaderboards.huntTop[0].displayName}</strong> (
                      {data.leaderboards.huntTop[0].completed
                        ? formatElapsed(data.leaderboards.huntTop[0].elapsedMs)
                        : `Step ${data.leaderboards.huntTop[0].huntStep}`}
                      )
                    </div>
                  ) : null}
                </Card>
              </Space>
            ),
          },
          {
            key: 'polls',
            label: `Live Polls (${data.polls.length})`,
            children: (
              <Space direction="vertical" style={{ width: '100%' }} size="middle">
                <Card size="small" title="Create Live Prediction Round">
                  <Row gutter={[8, 8]}>
                    <Col xs={24} md={10}>
                      <Input
                        placeholder="Question (e.g., Who wins the ring hunt?)"
                        value={newPoll.title}
                        onChange={(e) => setNewPoll((p) => ({ ...p, title: e.target.value }))}
                      />
                    </Col>
                    <Col xs={12} md={5}>
                      <Input
                        placeholder="Option A"
                        value={newPoll.optionA}
                        onChange={(e) => setNewPoll((p) => ({ ...p, optionA: e.target.value }))}
                      />
                    </Col>
                    <Col xs={12} md={5}>
                      <Input
                        placeholder="Option B"
                        value={newPoll.optionB}
                        onChange={(e) => setNewPoll((p) => ({ ...p, optionB: e.target.value }))}
                      />
                    </Col>
                    <Col xs={24} md={4}>
                      <Button block type="primary" icon={<PlusOutlined />} onClick={handleCreatePoll}>
                        Launch
                      </Button>
                    </Col>
                  </Row>
                </Card>

                <List
                  dataSource={data.polls}
                  renderItem={(poll) => (
                    <List.Item
                      actions={
                        poll.status === 'resolved'
                          ? [<Tag key="done" color="green">Winner: {poll.winner === 'A' ? poll.optionA : poll.optionB}</Tag>]
                          : [
                              poll.status !== 'open' ? (
                                <Button key="open" size="small" type="primary" onClick={() => handlePollUpdate(poll.id, { status: 'open' })}>
                                  Open
                                </Button>
                              ) : (
                                <Button key="lock" size="small" onClick={() => handlePollUpdate(poll.id, { status: 'locked' })}>
                                  Lock
                                </Button>
                              ),
                              <Button key="winA" size="small" onClick={() => handlePollUpdate(poll.id, { status: 'resolved', winner: 'A' })}>
                                {poll.optionA} Won
                              </Button>,
                              <Button key="winB" size="small" onClick={() => handlePollUpdate(poll.id, { status: 'resolved', winner: 'B' })}>
                                {poll.optionB} Won
                              </Button>,
                            ].filter(Boolean)
                      }
                    >
                      <List.Item.Meta
                        title={
                          <Space>
                            <Tag color={poll.status === 'open' ? 'green' : poll.status === 'locked' ? 'orange' : 'blue'}>
                              {poll.status}
                            </Tag>
                            <span>{poll.title}</span>
                          </Space>
                        }
                        description={`${poll.optionA} (${poll.pctA}%) vs ${poll.optionB} (${poll.pctB}%) • Pool: ${poll.pool} coins`}
                      />
                    </List.Item>
                  )}
                />
              </Space>
            ),
          },
          {
            key: 'settings',
            label: 'Meme Flavor & Wi-Fi QR',
            children: (
              <Row gutter={[16, 16]}>
                <Col xs={24} md={12}>
                  <Card size="small" title="Theme & Meme Pack">
                    <Space direction="vertical" style={{ width: '100%' }}>
                      <Select
                        style={{ width: '100%' }}
                        value={data.config.flavor}
                        loading={saving}
                        onChange={(val) => handleSwitchFlavor(val, false)}
                        options={(data.flavors || []).map((f) => ({
                          value: f.key,
                          label: `${f.label} — ${f.tagline}`,
                        }))}
                      />
                      <Popconfirm
                        title="Replace all QR spots & clues with this flavor pack's default templates?"
                        onConfirm={() => handleSwitchFlavor(data.config.flavor, true)}
                      >
                        <Button size="small">Reset QR Spots to Selected Pack Defaults</Button>
                      </Popconfirm>
                    </Space>
                  </Card>
                </Col>
                <Col xs={24} md={12}>
                  <Card size="small" title="Venue Wi-Fi QR Poster">
                    <Space direction="vertical" style={{ width: '100%' }}>
                      <Input
                        placeholder="Wi-Fi Network Name (SSID)"
                        value={wifiName}
                        onChange={(e) => setWifiName(e.target.value)}
                      />
                      <Input
                        placeholder="Wi-Fi Password"
                        value={wifiPassword}
                        onChange={(e) => setWifiPassword(e.target.value)}
                      />
                      <Button type="primary" loading={saving} onClick={handleSaveWifi}>
                        Save Wi-Fi QR Details
                      </Button>
                    </Space>
                  </Card>
                </Col>
              </Row>
            ),
          },
        ]}
      />
    </Card>
  );
};

export default EngagementAdminPanel;
