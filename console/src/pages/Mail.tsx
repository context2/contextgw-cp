// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button, Group, SegmentedControl, Text, TextInput } from '@mantine/core';
import { useRef, useState } from 'react';
import { api, useApi } from '../api';
import { type Column, CodeBlock, DataTable, ErrorBlock, Page, Section, Summary, TimeAgo, notify, useGo, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { StatusBadge } from '../ui/status';

interface Status {
  configured: boolean; transport: string; sender: string; host: string; api: boolean; sent: number; failed: number;
  templates: { id: string; name: string; group: string; subject: string }[];
}
interface Entry { id: string; at: string; template: string; to: string; subject: string | null; state: string; error: string | null; transport: string }
interface Shown { id: string; name: string; group: string; subject: string; html: string; text: string }

const tone = (state: string) => (state === 'sent' ? 'success' : state === 'failed' ? 'danger' : 'neutral');

function Template({ id }: { id: string }) {
  const view = useApi<Shown>(`/mail/templates/${id}`);
  const status = useApi<Status>('/mail');
  const [as, setAs] = useState('preview');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const send = async () => {
    setBusy(true);
    await notify(api('/mail/test', 'POST', { template: id, to }), `Sent a test to ${to}`);
    setBusy(false);
  };
  const d = view.data;
  return (
    <Page title={d?.name ?? ''} crumbs={[{ label: 'Mail', to: ['mail'] }, { label: d?.name ?? '' }]}
      description={d ? `Subject: ${d.subject}. The preview is filled with sample data.` : undefined}
      actions={<SegmentedControl value={as} onChange={setAs} data={[{ value: 'preview', label: 'Preview' }, { value: 'text', label: 'Plain text' }]} />}>
      {view.error ? <ErrorBlock error={view.error} /> : !d ? <Loading compact /> : (
        <>
          <Section title="Message">
            {as === 'preview' ? (
              <div className="mail-frame" style={{ maxWidth: 640 }}>
                <iframe ref={frame} title={d.name} srcDoc={d.html} onLoad={() => { const f = frame.current; if (f?.contentDocument) f.style.height = `${f.contentDocument.documentElement.scrollHeight}px`; }} />
              </div>
            ) : <CodeBlock code={d.text} />}
          </Section>
          <div className="split-form">
            <Section split title="Send a test" description={status.data?.configured ? `From ${status.data.sender}.` : 'Mail is not set up yet, so a test cannot be sent.'}>
              <TextInput label="To" placeholder="you@example.com" value={to} onChange={(e) => setTo(e.currentTarget.value)}
                error={to && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to) ? 'Not an email address' : undefined} />
              <Group justify="flex-end" mt="md">
                <Button loading={busy} disabled={!status.data?.configured || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)} onClick={send}>Send the test</Button>
              </Group>
            </Section>
          </div>
        </>
      )}
    </Page>
  );
}

export default function Mail({ id }: { id?: string }) {
  const go = useGo();
  const status = useApi<Status>('/mail');
  const log = useApi<{ mail: Entry[] }>('/mail/log');
  const s = status.data;
  const entries = log.data?.mail ?? [];
  const list = useListing(entries, { search: (m) => [m.to, m.template, m.subject], sorts: { at: (m) => m.at }, sort: ['at', 'desc'], pageSize: 10 });
  if (id) return <Template id={id} />;
  const templates: Column<Status['templates'][number]>[] = [
    { key: 'name', title: 'Template', render: (t) => <Text size="sm" fw={500}>{t.name}</Text> },
    { key: 'group', title: 'Group', render: (t) => t.group },
    { key: 'subject', title: 'Subject', render: (t) => <Text size="sm" c="dimmed">{t.subject}</Text> },
  ];
  const sent: Column<Entry>[] = [
    { key: 'at', title: 'When', sortable: true, render: (m) => <TimeAgo iso={m.at} /> },
    { key: 'to', title: 'To', render: (m) => m.to },
    { key: 'template', title: 'Template', render: (m) => <span className="mono">{m.template}</span> },
    { key: 'state', title: 'State', render: (m) => <StatusBadge upper tone={tone(m.state)}>{m.state}</StatusBadge> },
    { key: 'error', title: 'Detail', render: (m) => <Text size="sm" c="dimmed" truncate maw={280}>{m.error ?? m.subject ?? ''}</Text> },
  ];
  return (
    <Page title="Mail" description="The messages the control plane sends: invoices, invitations, plan and usage notices. They go out over SendPulse.">
      {status.error ? <ErrorBlock error={status.error} /> : !s ? <Loading compact /> : (
        <>
          {!s.configured && (
            <Alert color="yellow" variant="light" title="Mail is not set up">
              Set <span className="mono">CP_SMTP_USER</span> and <span className="mono">CP_SMTP_PASSWORD</span> to your SendPulse SMTP login, and
              <span className="mono"> CP_MAIL_FROM</span> to an address SendPulse has verified. Nothing is sent until then.
            </Alert>
          )}
          <Summary perRow={3} items={[
            { label: 'Transport', info: 'How mail goes out: SendPulse SMTP, or its REST API.', value: s.transport === 'api' ? 'REST API' : 'SMTP' },
            { label: 'Sent', info: 'Messages handed to SendPulse, from the recent log.', value: s.sent },
            { label: 'Failed', info: 'Messages that could not be handed over.', value: s.failed },
          ]} />
          <Section title="Templates" description={`Sent from ${s.sender} through ${s.host}.`}>
            <DataTable label="Templates" columns={templates} rows={s.templates} rowKey={(t) => t.id} onRowClick={(t) => go('mail', t.id)} />
          </Section>
          <Section title="Recent mail">
            <DataTable label="Recent mail" columns={sent} rows={entries} listing={list} rowKey={(m) => m.id} />
          </Section>
        </>
      )}
    </Page>
  );
}
