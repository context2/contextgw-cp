// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button, SegmentedControl, Text, TextInput } from '../ui/kit';
import { Row, Rows } from '../ui/FormRows';
import { useRef, useState } from 'react';
import { api, useApi } from '../api';
import {
  type Column, CodeBlock, DataTable, ErrorBlock, Page, Section, Stamp, notify, useGo, useListing,
} from '../ui';
import { SectionSkeleton, TableSkeleton, useSettled } from '../ui/Loading';
import { PageTabs, TabPanel } from '../ui/Tabs';
import { StatusBadge } from '../ui/status';

interface Status {
  configured: boolean; transport: string; sender: string; host: string; api: boolean; sent: number; failed: number;
  templates: { id: string; name: string; group: string; subject: string }[];
}
interface Entry { id: string; at: string; template: string; to: string; subject: string | null; state: string; error: string | null; transport: string }
interface Shown { id: string; name: string; group: string; subject: string; html: string; text: string }

const TABS = [{ id: 'templates', label: 'Templates' }, { id: 'recent', label: 'Recent Mail' }];
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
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
  const ready = useSettled(!!(view.data || view.error));
  const d = ready ? view.data : undefined;
  return (
    <Page title={d?.name ?? ''} crumbs={[{ label: 'Mail', to: ['mail'] }, { label: d?.name ?? '' }]}
      description={d ? `Subject: ${d.subject}. Sample data fills the preview.` : undefined}
      actions={<SegmentedControl aria-label="Show as" value={as} onChange={setAs} data={[{ value: 'preview', label: 'Preview' }, { value: 'text', label: 'Plain Text' }]} />}>
      {view.error ? <ErrorBlock error={view.error} onRetry={view.reload} /> : !d ? <><SectionSkeleton rows={6} /><SectionSkeleton rows={1} /></> : (
        <>
          <Section title="Message">
            {as === 'preview' ? (
              <div className="mail-frame" style={{ maxWidth: 640 }}>
                <iframe ref={frame} title={d.name} srcDoc={d.html} onLoad={() => { const f = frame.current; if (f?.contentDocument) f.style.height = `${f.contentDocument.documentElement.scrollHeight}px`; }} />
              </div>
            ) : <CodeBlock code={d.text} />}
          </Section>
          <Section title="Send a Test" description={status.data?.configured ? `From ${status.data.sender}.` : 'Mail is not set up yet.'}
            actions={<Button loading={busy} disabled={!status.data?.configured || !EMAIL.test(to)} onClick={send}>Send the Test</Button>}>
            <Rows>
              <Row label="To" description="Where the test goes." htmlFor="m-to">
                <TextInput id="m-to" aria-label="To" placeholder="you@example.com" value={to} onChange={(e) => setTo(e.currentTarget.value)}
                  error={to && !EMAIL.test(to) ? 'Not an email address' : undefined} />
              </Row>
            </Rows>
          </Section>
        </>
      )}
    </Page>
  );
}

export default function Mail({ id }: { id?: string }) {
  const go = useGo();
  const status = useApi<Status>('/mail');
  const log = useApi<{ mail: Entry[] }>('/mail/log');
  const ready = useSettled(!!(status.data || status.error));
  const s = ready ? status.data : undefined;
  const entries = log.data?.mail ?? [];
  const list = useListing(entries, { search: (m) => [m.to, m.template, m.subject], sorts: { at: (m) => m.at }, sort: ['at', 'desc'], pageSize: 10 });
  if (id && !TABS.some((t) => t.id === id)) return <Template id={id} />;
  const tab = TABS.some((t) => t.id === id) ? id! : 'templates';
  const templates: Column<Status['templates'][number]>[] = [
    { key: 'name', title: 'Template', render: (t) => <Text size="sm" fw={500}>{t.name}</Text> },
    { key: 'group', title: 'Group', render: (t) => t.group },
    { key: 'subject', title: 'Subject', render: (t) => <Text size="sm" c="dimmed">{t.subject}</Text> },
  ];
  const sent: Column<Entry>[] = [
    { key: 'at', title: 'When', sortable: true, render: (m) => <Stamp iso={m.at} /> },
    { key: 'to', title: 'To', render: (m) => m.to },
    { key: 'template', title: 'Template', render: (m) => <span className="mono">{m.template}</span> },
    { key: 'state', title: 'State', render: (m) => <StatusBadge tone={tone(m.state)}>{m.state}</StatusBadge> },
    { key: 'error', title: 'Detail', value: (m) => m.error ?? m.subject, render: (m) => <Text size="sm" c="dimmed" truncate maw={280}>{m.error ?? m.subject}</Text> },
  ];
  return (
    <Page title="Mail" description="Every message the control plane sends, and how."
      tabs={<PageTabs id="mail" tabs={TABS} value={tab} onChange={(v) => go('mail', v === 'templates' ? undefined : v)} />}>
      {status.error ? <ErrorBlock error={status.error} onRetry={status.reload} /> : !s ? <TableSkeleton toolbar={false} columns={['text', 'text', 'text']} /> : (
        <TabPanel id="mail" value={tab}>
          {!s.configured && (
            <Alert color="yellow" title="Mail is not set up">
              Set <span className="mono">CP_RESEND_API_KEY</span> to a Resend API key, and
              <span className="mono"> CP_MAIL_FROM</span> to an address on a domain verified in Resend. Nothing is sent until then.
            </Alert>
          )}
          {tab === 'templates' ? (
            <Section title="Templates" description={`Sent from ${s.sender} through ${s.host}.`}>
              <DataTable label="Templates" columns={templates} rows={s.templates} rowKey={(t) => t.id} onRowClick={(t) => go('mail', t.id)} />
            </Section>
          ) : (
            <Section title="Recent Mail" description={`${s.sent} sent, ${s.failed} failed in the recent log.`}>
              <DataTable label="Recent Mail" columns={sent} rows={entries} listing={list} rowKey={(m) => m.id} />
            </Section>
          )}
        </TabPanel>
      )}
    </Page>
  );
}
