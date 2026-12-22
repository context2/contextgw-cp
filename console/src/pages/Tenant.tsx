// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, NumberInput, Select, Text, TextInput } from '@mantine/core';
import { useEffect, useState } from 'react';
import { type Catalog, type OrgDetail, api, useApi } from '../api';
import { KeyRound, Lock, Pencil, Play, Plus, Trash } from '../icons';
import { type Column, CodeBlock, Confirm, type ConfirmState, DataTable, Dialog, ErrorBlock, FormGrid, Page, Section, Summary, notify, useGo, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { RowMenu } from '../ui/RowMenu';
import { Gauge, HANDLE, label, short, statusOf } from './shared';
import { Accounts } from './Users';

const key = (o: { gateway: string; org_id: string }) => `${o.gateway}:${o.org_id}`;

function Edit({ org, catalog, onClose, onSaved }: { org: OrgDetail | null; catalog?: Catalog; onClose: () => void; onSaved: () => void }) {
  const [plan, setPlan] = useState('');
  const [limits, setLimits] = useState<Record<string, number | ''>>({});
  useEffect(() => {
    if (!org) return;
    setPlan(org.plan_id);
    setLimits(Object.fromEntries((catalog?.limits ?? []).map((l) => [l, org.plan.limits[l] ?? ''])));
  }, [org, catalog]);
  const save = async () => {
    if (!org) return;
    const body = { plan_id: plan, limits: Object.fromEntries(Object.entries(limits).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)])) };
    if (await notify(api(`/orgs/${key(org)}`, 'PATCH', body), `Saved ${org.name}`)) {
      onClose();
      onSaved();
    }
  };
  return (
    <Dialog opened={org !== null} onClose={onClose} title={`Plan and limits: ${org?.name ?? ''}`} size="lg"
      subtitle="A limit set here wins over the plan’s own, until the plan is changed again."
      footer={(<><Button variant="default" onClick={onClose}>Cancel</Button><Button onClick={save}>Save</Button></>)}>
      <Select label="Plan" data={Object.entries(catalog?.plans ?? {}).map(([value, p]) => ({ value, label: p.name }))} value={plan} onChange={(v) => v && setPlan(v)} />
      <div className="limit-grid">
        {(catalog?.limits ?? []).map((l) => (
          <NumberInput key={l} label={label(l)} min={0} value={limits[l] ?? ''} onChange={(v) => setLimits({ ...limits, [l]: v === '' ? '' : Number(v) })} />
        ))}
      </div>
    </Dialog>
  );
}

function Mint({ org, onClose }: { org: OrgDetail | null; onClose: () => void }) {
  const [subject, setSubject] = useState('first-admin');
  const [role, setRole] = useState<string>('admin');
  const [token, setToken] = useState('');
  useEffect(() => { setToken(''); }, [org]);
  const mint = async () => {
    if (!org) return;
    const out = await notify(api<{ token: string }>(`/orgs/${key(org)}/tokens`, 'POST', { subject, role }), 'Token minted');
    if (out) setToken(out.token);
  };
  return (
    <Dialog opened={org !== null} onClose={onClose} title={token ? 'Copy the token now' : `Mint a token: ${org?.name ?? ''}`}
      subtitle={token ? 'It is shown once and cannot be read again.' : 'A token inside this organization, for its first administrator or an integration.'}
      footer={token ? <Button onClick={onClose}>Done</Button>
        : (<><Button variant="default" onClick={onClose}>Cancel</Button><Button disabled={!/^[A-Za-z0-9._@-]{1,128}$/.test(subject)} onClick={mint}>Mint</Button></>)}>
      {token ? <CodeBlock code={token} /> : (
        <FormGrid>
          <TextInput label="Subject" value={subject} onChange={(e) => setSubject(e.currentTarget.value)} data-autofocus />
          <Select label="Role" data={['admin', 'developer', 'member']} value={role} onChange={(v) => v && setRole(v)} />
        </FormGrid>
      )}
    </Dialog>
  );
}

export default function Tenant({ id }: { id?: string }) {
  const go = useGo();
  const orgs = useApi<{ orgs: OrgDetail[] }>(id ? `/orgs?tenant=${encodeURIComponent(id)}&detail=true` : null);
  const catalog = useApi<Catalog>('/catalog');
  const [editing, setEditing] = useState<OrgDetail | null>(null);
  const [minting, setMinting] = useState<OrgDetail | null>(null);
  const [adding, setAdding] = useState<{ org_id: string; name: string; parent: string | null } | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const rows = orgs.data?.orgs ?? [];
  const top = rows.find((o) => !o.parent);
  const depth = (o: OrgDetail): number => (o.parent && rows.some((x) => x.org_id === o.parent) ? 1 + depth(rows.find((x) => x.org_id === o.parent) as OrgDetail) : 0);
  const list = useListing(rows, { search: (o) => [o.name, o.org_id], sorts: { name: (o) => o.name.toLowerCase() }, sort: ['name', 'asc'], pageSize: 25 });

  const flip = (o: OrgDetail) => notify(api(`/orgs/${key(o)}`, 'PATCH', { status: o.status === 'active' ? 'suspended' : 'active' }),
    o.status === 'active' ? `Suspended ${o.name}` : `Reactivated ${o.name}`).then(() => orgs.reload());
  const remove = (o: OrgDetail) => setConfirm({
    title: 'Delete this organization?', label: 'Delete', danger: true,
    body: `${o.name} is removed from the gateway with its spaces and their documents. It must have no organizations inside it.`,
    run: async () => { await notify(api(`/orgs/${key(o)}`, 'DELETE'), `Deleted ${o.name}`); if (!o.parent) go('tenants'); else orgs.reload(); },
  });
  const add = async () => {
    if (!adding || !id) return;
    if (await notify(api('/orgs', 'POST', { ...adding, tenant: id }), `Created ${adding.name}`)) {
      setAdding(null);
      orgs.reload();
    }
  };

  const columns: Column<OrgDetail>[] = [
    { key: 'name', title: 'Organization', sortable: true, render: (o) => (
      <div style={{ paddingLeft: depth(o) * 16 }}><Text size="sm" fw={500}>{o.name}</Text><Text size="xs" c="dimmed" className="mono">{o.org_id}</Text></div>) },
    { key: 'plan', title: 'Plan', render: (o) => o.plan_name },
    { key: 'spaces', title: 'Spaces', render: (o) => <Gauge used={o.live.gauges?.spaces} cap={o.plan.limits.spaces} /> },
    { key: 'documents', title: 'Documents', render: (o) => <Gauge used={o.live.gauges?.documents} cap={o.plan.limits.documents} /> },
    { key: 'tokens', title: 'Tokens', render: (o) => <Gauge used={o.live.gauges?.tokens} cap={o.plan.limits.tokens} /> },
    { key: 'searches', title: 'Searches today', render: (o) => <Gauge used={o.live.today?.searches} cap={o.plan.limits.searches_per_day} /> },
    { key: 'models', title: 'Models', render: (o) => (<div style={{ whiteSpace: 'nowrap' }}><Text size="xs" className="mono">{short(o.plan.models.embedder)}</Text><Text size="xs" c="dimmed" className="mono">{short(o.plan.models.reranker)}</Text></div>) },
    { key: 'status', title: 'Status', render: (o) => (<>{statusOf(o.status)}{!o.synced && <Text size="xs" c="red" title={o.error ?? ''}>Not synced</Text>}</>) },
    { key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: 190, render: (o) => (
      <RowMenu label={o.name} actions={[
        { key: 'edit', label: 'Plan and limits', icon: <Pencil size={14} />, onClick: () => setEditing(o) },
        { key: 'token', label: 'Mint a token', icon: <KeyRound size={14} />, onClick: () => setMinting(o) },
        { key: 'suspend', label: o.status === 'active' ? 'Suspend' : 'Reactivate', icon: o.status === 'active' ? <Lock size={14} /> : <Play size={14} />, onClick: () => flip(o) },
        { key: 'delete', label: 'Delete', icon: <Trash size={14} />, danger: true, onClick: () => remove(o) },
      ]} />) },
  ];

  return (
    <Page title={top?.name ?? ''} crumbs={[{ label: 'Tenants', to: ['tenants'] }, { label: top?.name ?? '' }]}
      description={top ? `On ${top.gateway}. Organizations, live usage against plan limits, models and access.` : undefined}
      actions={<Button leftSection={<Plus size={14} />} onClick={() => setAdding({ org_id: '', name: '', parent: id ?? null })}>Add organization</Button>}>
      {orgs.error ? <ErrorBlock error={orgs.error} /> : !orgs.data ? <Loading compact /> : (
        <>
          <Summary items={[
            { label: 'Plan', info: 'The tenant’s plan.', value: top?.plan_name ?? '—' },
            { label: 'Status', info: 'A suspended organization refuses every call.', value: top ? statusOf(top.status) : '—' },
            { label: 'Organizations', info: 'The tenant’s organizations, including itself.', value: rows.length },
          ]} />
          <Section title="Organizations"><DataTable label="Organizations" columns={columns} rows={rows} listing={list} rowKey={(o) => key(o)} /></Section>
          <Section title="Accounts" description="The people in the identity provider whose unit is this tenant or one of its organizations."><Accounts tenant={id} /></Section>
        </>
      )}
      <Edit org={editing} catalog={catalog.data} onClose={() => setEditing(null)} onSaved={orgs.reload} />
      <Mint org={minting} onClose={() => setMinting(null)} />
      <Dialog opened={adding !== null} onClose={() => setAdding(null)} title="Add an organization"
        footer={(<><Button variant="default" onClick={() => setAdding(null)}>Cancel</Button>
          <Button disabled={!adding || !HANDLE.test(adding.org_id) || !adding.name.trim()} onClick={add}>Create</Button></>)}>
        {adding && (
          <FormGrid>
            <TextInput label="Name" value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.currentTarget.value })} data-autofocus />
            <TextInput label="Handle" description="Lower case letters, digits and hyphens" value={adding.org_id}
              error={adding.org_id && !HANDLE.test(adding.org_id) ? 'Not a valid handle' : undefined}
              onChange={(e) => setAdding({ ...adding, org_id: e.currentTarget.value })} />
            <Select label="Inside" data={rows.map((o) => ({ value: o.org_id, label: o.name }))} value={adding.parent} onChange={(v) => setAdding({ ...adding, parent: v })} />
          </FormGrid>
        )}
      </Dialog>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}
