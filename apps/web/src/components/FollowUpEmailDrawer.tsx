import { useEffect, useState } from 'react';
import { meetingsApi, type OutcomeAnalysisResult } from '../api';
import { useToast } from '../store';
import { Button, Drawer, Input, Textarea } from './clay';
import { MailIcon, SendIcon } from './Icons';

interface FollowUpEmailDrawerProps {
  open: boolean;
  meetingId: string;
  meetingTitle?: string;
  draft: OutcomeAnalysisResult['follow_up_draft'] | null;
  onClose: () => void;
  onSent?: (receipt: { provider: string; message_id?: string; recipients: string[] }) => void;
}

export default function FollowUpEmailDrawer({
  open,
  meetingId,
  meetingTitle,
  draft,
  onClose,
  onSent,
}: FollowUpEmailDrawerProps) {
  const toast = useToast();
  const [recipientsText, setRecipientsText] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [humanApproved, setHumanApproved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentReceipt, setSentReceipt] = useState<{ provider: string; message_id?: string; recipients: string[] } | null>(null);

  useEffect(() => {
    if (!open) return;
    setSentReceipt(null);
    setHumanApproved(false);
    if (draft) {
      setRecipientsText((draft.recipients ?? []).join(', '));
      setSubject(draft.subject || `Follow-up: ${meetingTitle || 'Executive Meeting'}`);
      setBody(draft.body || '');
    } else {
      meetingsApi
        .getFollowUpDraft(meetingId)
        .then(loaded => {
          setRecipientsText((loaded.recipients ?? []).join(', '));
          setSubject(loaded.subject || '');
          setBody(loaded.body || '');
        })
        .catch(() => {
          setSubject(`Follow-up: ${meetingTitle || 'Meeting Summary & Next Steps'}`);
        });
    }
  }, [open, draft, meetingId, meetingTitle]);

  const parseRecipients = () =>
    recipientsText
      .split(/[,;\s]+/)
      .map(s => s.trim())
      .filter(s => s.includes('@'));

  const handleSaveDraft = async () => {
    if (!draft?.id) {
      toast('Draft edits saved locally', 'info', '✦');
      return;
    }
    setSaving(true);
    try {
      await meetingsApi.updateFollowUpDraft(meetingId, draft.id, {
        recipients: parseRecipients(),
        subject,
        body,
        status: 'reviewed',
      });
      toast('Follow-up draft saved as reviewed', 'success', '✓');
    } catch (e: any) {
      toast(e?.message || 'Could not save draft', 'error', '✗');
    } finally {
      setSaving(false);
    }
  };

  const handleApproveAndSend = async () => {
    const recipients = parseRecipients();
    if (recipients.length === 0) {
      toast('Enter at least one valid email address', 'error', '!');
      return;
    }
    if (!humanApproved) {
      toast('Confirm the approval checkbox before sending', 'error', '!');
      return;
    }
    setSending(true);
    try {
      const res = await meetingsApi.sendFollowUpDraft(meetingId, {
        recipients,
        subject: subject.trim(),
        body: body.trim(),
        approved_by_user: true,
        draft_id: draft?.id,
      });
      setSentReceipt({
        provider: res.provider,
        message_id: res.message_id,
        recipients: res.recipients,
      });
      toast(`Email sent via ${res.provider}`, 'success', '✓');
      onSent?.({
        provider: res.provider,
        message_id: res.message_id,
        recipients: res.recipients,
      });
    } catch (e: any) {
      toast(e?.message || 'Failed to send email', 'error', '✕');
    } finally {
      setSending(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Review & Approve Follow-Up Email"
      subtitle="Human-in-the-loop required • Resend / SendGrid"
      icon={
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: 16,
            background: 'var(--accent-soft)',
            color: 'var(--accent-deep)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <MailIcon size={18} />
        </div>
      }
      footer={
        <>
          <Button variant="secondary" onClick={handleSaveDraft} loading={saving} disabled={sending}>
            Save Draft
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={sending}
            disabled={!humanApproved}
            onClick={handleApproveAndSend}
          >
            <SendIcon size={14} /> Approve &amp; Send
          </Button>
        </>
      }
    >
      {sentReceipt && (
        <div className="clay-well" style={{ background: 'var(--success-soft)' }}>
          <strong style={{ color: 'var(--success)' }}>✓ Sent via {sentReceipt.provider.toUpperCase()}</strong>
          <div style={{ fontSize: 13, color: 'var(--text-primary)', marginTop: 4 }}>
            To: {sentReceipt.recipients.join(', ')}
            {sentReceipt.message_id ? ` · ID: ${sentReceipt.message_id}` : ''}
          </div>
        </div>
      )}

      <Input
        label="Recipients (comma-separated valid emails)"
        type="text"
        value={recipientsText}
        onChange={e => setRecipientsText(e.target.value)}
        placeholder="sarah@acme.com, david@acme.com"
      />

      <Input
        label="Subject"
        type="text"
        value={subject}
        onChange={e => setSubject(e.target.value)}
        placeholder="Follow-up & Agreed Next Steps"
      />

      <Textarea
        label="Message Body"
        rows={9}
        value={body}
        onChange={e => setBody(e.target.value)}
        style={{ resize: 'vertical' }}
      />

      <label
        className="clay-well"
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 12,
          cursor: 'pointer',
          fontSize: 14,
          color: 'var(--text-primary)',
        }}
      >
        <input
          type="checkbox"
          checked={humanApproved}
          onChange={e => setHumanApproved(e.target.checked)}
          style={{ width: 20, height: 20, marginTop: 2, accentColor: 'var(--accent)', flexShrink: 0 }}
        />
        <span>
          <strong>Human Approval Confirmed:</strong> I reviewed the recipients and claims and authorize live external dispatch.
        </span>
      </label>
    </Drawer>
  );
}
