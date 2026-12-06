import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Banner, Button, Card, Field, FormScroll, Row, StatusPill, colors, kindColor, text } from '../components/ui';
import { MileageChart } from '../components/MileageChart';
import {
  deleteReading,
  deleteSchedule,
  refresh,
  saveSchedule,
  setReading,
  updateFuel,
  updateReading,
  updateService,
  useSheet,
} from '../lib/api';
import {
  byUrgency,
  formatCost,
  formatDate,
  formatReading,
  interval,
  displayName,
  itemIcon,
  fuelStats,
  isVehicle,
  isBill,
  billsFor,
  nameFor,
  itemTitle,
  meterLabel,
  newestFirst,
  nextDue,
  isISODate,
  parseNumber,
  entryLabel,
  perMonth,
  readingHistory,
  toISODate,
  summarize,
  activeWarranties,
  isIssue,
  openIssues,
  warrantyForIssue,
  warrantyUntil,
  work,
  kindOf,
  type Meter,
  type Reading,
  type ScheduleItem,
} from '../lib/format';

export default function ItemScreen() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const { data, loading, error } = useSheet();
  const [reading, setReadingText] = useState('');
  const [readingDate, setReadingDate] = useState(toISODate(new Date()));
  const [allReadings, setAllReadings] = useState(false);
  const [meterOpen, setMeterOpen] = useState(false);
  const [editingReading, setEditingReading] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<string | null>(null); // service being edited
  const [open, setOpen] = useState<string | null>(null); // service row expanded
  const [showNever, setShowNever] = useState(false);

  const it = data?.items.find((x) => x.name === name);
  if (!data || !it) {
    return (
      <View style={styles.wrap}>
        <Text style={text.muted}>{loading ? 'Loading…' : 'Not found.'}</Text>
      </View>
    );
  }
  const m = it.meter;
  const schedule = byUrgency(data.schedule.filter((s) => s.item === it.name));
  const logged = schedule.filter((s) => s.status !== 'No record');
  const neverLogged = schedule.filter((s) => s.status === 'No record');
  const history = newestFirst(data.log.filter((e) => e.item === it.name));
  const sum = summarize(it, data);
  const monthOut = toISODate(new Date(Date.now() + 30 * 86_400_000));
  const dueWithinMonth =
    !!sum.next &&
    (sum.next.status === 'Overdue' || sum.next.status === 'Due soon' || (!!sum.next.nextDate && sum.next.nextDate <= monthOut));
  const readings = readingHistory(it.name, data);
  const usage = perMonth(it.name, data);
  const fuel = isVehicle(it) ? fuelStats(it.name, data) : null;
  const title = itemTitle(it);
  const issues = openIssues(it.name, data);
  const warranties = activeWarranties(it, data);
  /** "Open · 🛡️ under warranty" or "Resolved 2026-12-20 by EGR valve replacement". */
  const issueStatus = (e: (typeof history)[number]) => {
    if (!e.resolved) return `Open${warrantyForIssue(e, data).length ? ' · 🛡️ under warranty' : ''}`;
    const fix = data.log.find((x) => x.id === e.fixedBy);
    return `Resolved ${formatDate(e.resolved)}${fix ? ` by ${fix.service}` : ''}`;
  };

  async function run(fn: () => Promise<unknown>, done?: () => void) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      done?.();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const saveReading = () => {
    const n = parseNumber(reading);
    if (n === null || Number.isNaN(n) || n < 0) return setMsg('Type the reading as a number.');
    if (!isISODate(readingDate)) return setMsg('Date should look like 2026-11-21.');
    const go = () =>
      run(
        () => setReading(it.name, n, readingDate),
        () => {
          setReadingText('');
          setReadingDate(toISODate(new Date()));
        },
      );
    // A lower number on a newer date is probably a typo (or fixing a guess).
    if (it.reading !== null && n < it.reading && readingDate >= (it.readingUpdated || '')) {
      Alert.alert('Lower than before?', `It says ${formatReading(it.reading, m)}. Save ${formatReading(n, m)} anyway?`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Save', onPress: go },
      ]);
    } else go();
  };

  const details = (s: ScheduleItem) => [interval(s, m).replace(/^every/, 'Every'), s.part].filter(Boolean);

  // Open Log service with this service picked and the current reading filled in.
  const markDone = (s: ScheduleItem) =>
    router.push({
      pathname: '/add',
      params: { item: it.name, service: s.service, reading: it.reading !== null ? String(it.reading) : '' },
    });

  const renderService = (s: (typeof schedule)[number], i: number) => (
    <View key={s.service} style={[styles.svcCard, open === s.service && { borderColor: colors.primary }]}>
      <Pressable
        onPress={() => setOpen(open === s.service ? null : s.service)}
        style={({ pressed }) => [styles.svcRow, pressed && { opacity: 0.6 }]}
        accessibilityRole="button"
        accessibilityState={{ expanded: open === s.service }}
      >
        <View style={{ flex: 1 }}>
          <Text style={[text.body, { fontWeight: '600' }]}>
            {s.service}
            {history.find((e) => e.service === s.service)?.troubleshooting ? ' *' : ''}
          </Text>
          {nextDue(s, m) ? (
            <Text style={text.muted} numberOfLines={1}>
              Next: {nextDue(s, m)}
            </Text>
          ) : null}
        </View>
        {(s.status === 'Overdue' || s.status === 'Due soon') && <StatusPill status={s.status} />}
        <Text style={styles.chevron}>{open === s.service ? '⌃' : '⌄'}</Text>
      </Pressable>
      {open === s.service && (
        <View style={{ paddingBottom: 10, gap: 4 }}>
          {details(s).map((line) => (
            <Text key={line} style={text.muted}>
              {line}
            </Text>
          ))}
          {(() => {
            const recent = work(history).filter((e) => e.service === s.service);
            return recent.length ? (
              <>
                <Text style={[text.section, { marginTop: 6 }]}>Recent records</Text>
                {recent.slice(0, 3).map((e) => (
                  <Pressable
                    key={e.id || e.date}
                    onPress={e.id ? () => router.push({ pathname: '/add', params: { id: e.id } }) : undefined}
                    style={({ pressed }) => [styles.readingRow, pressed && { opacity: 0.6 }]}
                  >
                    <Text style={text.body}>
                      {formatDate(e.date)}
                      {e.troubleshooting ? ' *' : ''}
                    </Text>
                    <Text style={text.muted}>
                      {[e.reading !== null && m && formatReading(e.reading, m), formatCost(e.cost)].filter(Boolean).join(' · ')}
                      {e.id ? '  ✎' : ''}
                    </Text>
                  </Pressable>
                ))}
              </>
            ) : null;
          })()}
          <Row style={{ marginTop: 6 }}>
            <Button label="Log it as done" onPress={() => markDone(s)} style={{ flex: 1 }} />
            <Button label="Edit schedule" variant="outline" onPress={() => setEditing(s.service)} style={{ flex: 1 }} />
          </Row>
        </View>
      )}
    </View>
  );

  return (
    <FormScroll contentContainerStyle={styles.wrap} refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} />}>
      <Stack.Screen
        options={{
          title: `${itemIcon(it)} ${displayName(it)}`,
          headerRight: () => (
            <Pressable
              onPress={() => router.push({ pathname: '/edit', params: { name: it.name } })}
              hitSlop={12}
              accessibilityRole="button"
            >
              <Text style={{ color: colors.primary, fontSize: 16 }}>Edit</Text>
            </Pressable>
          ),
        }}
      />
      {it.vin || it.plate ? (
        <Text style={text.muted}>{[it.plate && `Plate ${it.plate}`, it.vin && `VIN ${it.vin}`].filter(Boolean).join(' · ')}</Text>
      ) : null}

      {billsFor(it.name, data).map((p) => (
        <Text
          key={p.name}
          style={text.muted}
          onPress={() => router.push({ pathname: '/item', params: { name: p.name } })}
          accessibilityRole="link"
        >
          🛡️ {[p.company || displayName(p), p.policyNumber].filter(Boolean).join(' · ')}
          <Text style={{ color: colors.primary }}> ›</Text>
        </Text>
      ))}

      {(msg || error) && (
        <Banner tone="warn">
          <Text style={text.body}>{msg || error}</Text>
        </Banner>
      )}

      {isBill(it) && (
        <>
          <Text style={text.heading}>Details</Text>
          <Card style={{ gap: 4 }}>
            {(
              [
                ['Company', it.company],
                ['Policy / account #', it.policyNumber],
                ['Agent', it.agent],
              ] as const
            )
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <Row key={k} style={{ justifyContent: 'space-between' }}>
                  <Text style={text.muted}>{k}</Text>
                  <Text style={[text.body, { flexShrink: 1, textAlign: 'right' }]} selectable>
                    {v}
                  </Text>
                </Row>
              ))}
            {it.phone ? (
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={text.muted}>Phone</Text>
                <Text
                  style={[text.body, { color: colors.primary }]}
                  onPress={() => Linking.openURL(`tel:${it.phone!.replace(/[^\d+]/g, '')}`)}
                >
                  {it.phone}
                </Text>
              </Row>
            ) : null}
            {it.covers?.length ? (
              <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <Text style={text.muted}>Covers</Text>
                <View style={{ flexShrink: 1, alignItems: 'flex-end' }}>
                  {it.covers.map((c) => (
                    <Text
                      key={c}
                      style={[text.body, { color: colors.primary }]}
                      onPress={() => router.push({ pathname: '/item', params: { name: c } })}
                    >
                      {nameFor(c, data)}
                    </Text>
                  ))}
                </View>
              </Row>
            ) : null}
            {it.notes ? <Text style={[text.muted, { marginTop: 4 }]}>{it.notes}</Text> : null}
          </Card>
        </>
      )}

      <Text style={text.heading}>Summary</Text>
      <Card>
        {it.purchased ? <Text style={text.body}>Purchased {formatDate(it.purchased)}</Text> : null}
        {dueWithinMonth ? (
          <Text style={[text.body, { color: sum.next!.status === 'Overdue' ? colors.danger : colors.warn }]}>
            {sum.next!.status === 'Overdue' ? 'Overdue' : 'Due soon'}: {sum.next!.service}, {nextDue(sum.next!, m)}
          </Text>
        ) : null}
        {sum.spent > 0 ? (
          <Text style={text.body}>
            Spent: {formatCost(sum.spent)} total · {formatCost(sum.spent6mo)} last 6 months
          </Text>
        ) : null}
        {usage !== null && m ? <Text style={text.body}>About {formatReading(usage, m)} per month</Text> : null}
        {warranties.map((w) => (
          <Text key={w.entry.id} style={text.body}>
            🛡️ Under warranty until {warrantyUntil(w, m)} <Text style={text.muted}>({w.entry.service})</Text>
          </Text>
        ))}
        {issues.map((e) => (
          <Text
            key={e.id}
            style={[text.body, { color: colors.danger }]}
            onPress={() => router.push({ pathname: '/add', params: { id: e.id } })}
          >
            ⚠️ {e.service}
            {warrantyForIssue(e, data).length ? ' · 🛡️ under warranty' : ''}
          </Text>
        ))}
      </Card>
      {m ? <MileageChart item={it.name} data={data} meter={m} /> : null}

      {m ? (
        <Card>
          <Pressable
            onPress={() => setMeterOpen(!meterOpen)}
            style={{ flexDirection: 'row', alignItems: 'center' }}
            accessibilityRole="button"
            accessibilityState={{ expanded: meterOpen }}
          >
            <View style={{ flex: 1 }}>
              <Text style={text.section}>{meterLabel(m)}</Text>
              <Text style={text.h2}>{it.reading === null ? 'Not set yet' : formatReading(it.reading, m)}</Text>
              {it.readingUpdated ? <Text style={text.muted}>as of {formatDate(it.readingUpdated)}</Text> : null}
            </View>
            <Text style={{ color: colors.primary, fontSize: 15 }}>{meterOpen ? 'Close ▴' : 'Update ▾'}</Text>
          </Pressable>
          {meterOpen && (
            <>
              <Row style={{ marginTop: 6 }}>
                <View style={{ flex: 1 }}>
                  <Field
                    label="New reading"
                    value={reading}
                    onChangeText={setReadingText}
                    placeholder={m === 'hours' ? 'e.g. 250' : 'e.g. 201500'}
                    keyboardType="number-pad"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Field label="On (date)" value={readingDate} onChangeText={setReadingDate} keyboardType="numbers-and-punctuation" />
                </View>
              </Row>
              <Button label="Save new reading" onPress={saveReading} disabled={busy || !reading.trim()} />
              {readings.length > 0 && (
                <>
                  <Text style={[text.section, { marginTop: 8 }]}>Recent readings</Text>
                  {(allReadings ? readings : readings.slice(0, 5)).map((r) =>
                    editingReading === r.id ? (
                      <ReadingEditor
                        key={r.id}
                        meter={m}
                        initial={r}
                        busy={busy}
                        onCancel={() => setEditingReading(null)}
                        service={r.service}
                        onOpenService={
                          r.entryId
                            ? () => router.push({ pathname: '/add', params: { id: r.entryId! } })
                            : r.fuelId
                              ? () => router.push({ pathname: '/fuel', params: { id: r.fuelId! } })
                              : undefined
                        }
                        onSave={(value, date) =>
                          run(
                            () => {
                              if (!r.service) return updateReading(r.id, value, date);
                              if (r.fuelId) {
                                const f = data.fuel?.find((x) => x.id === r.fuelId);
                                if (!f) throw new Error('That fill-up is gone. Pull to refresh.');
                                const { id: _fid, ...frest } = f;
                                return updateFuel(f.id, { ...frest, reading: value });
                              }
                              const e = data.log.find((x) => x.id === r.entryId);
                              if (!e) throw new Error('That service entry is gone. Pull to refresh.');
                              const { id: _id, ...rest } = e;
                              return updateService(e.id, { ...rest, reading: value });
                            },
                            () => setEditingReading(null),
                          )
                        }
                        onDelete={() =>
                          Alert.alert(`Delete ${formatReading(r.reading, m)} on ${formatDate(r.date)}?`, '', [
                            { text: 'Cancel', style: 'cancel' },
                            {
                              text: 'Delete',
                              style: 'destructive',
                              onPress: () =>
                                run(
                                  () => deleteReading(r.id),
                                  () => setEditingReading(null),
                                ),
                            },
                          ])
                        }
                      />
                    ) : (
                      <Pressable
                        key={r.id}
                        onPress={() => setEditingReading(r.id)}
                        style={({ pressed }) => [styles.readingRow, pressed && { opacity: 0.6 }]}
                      >
                        <Text style={text.body}>
                          {formatReading(r.reading, m)}
                          {r.service ? (
                            <Text style={text.muted}>
                              {' '}
                              · {r.fuelId ? '⛽' : '🔧'} {r.service}
                            </Text>
                          ) : null}
                        </Text>
                        <Text style={text.muted}>{formatDate(r.date)} ✎</Text>
                      </Pressable>
                    ),
                  )}
                  {readings.length > 5 && (
                    <Text style={{ color: colors.primary, fontSize: 15 }} onPress={() => setAllReadings(!allReadings)}>
                      {allReadings ? 'Show fewer' : `Show all ${readings.length}`}
                    </Text>
                  )}
                  <Text style={text.muted}>
                    Tap a reading to fix it. 🔧 and ⛽ readings come from service entries and fill-ups; fixing one updates that entry.
                  </Text>
                </>
              )}
            </>
          )}
        </Card>
      ) : null}

      {fuel && (
        <>
          <Text style={text.heading}>Fuel</Text>
          <Card style={{ gap: 4 }}>
            {(
              [
                [
                  'Last fill-up',
                  `${formatDate(fuel.last.date)} · ${fuel.last.gallons} gal${fuel.last.cost ? ` · ${formatCost(fuel.last.cost)}` : ''}`,
                ],
                ['Average MPG', fuel.mpg !== null ? fuel.mpg.toFixed(1) : '—'],
                ['Price / gal', fuel.price !== null ? formatCost(fuel.price) : '—'],
                ['Spend / month', fuel.perMonth !== null ? formatCost(fuel.perMonth) : '—'],
              ] as const
            ).map(([k, v]) => (
              <Row key={k} style={{ justifyContent: 'space-between' }}>
                <Text style={text.muted}>{k}</Text>
                <Text style={text.body}>{v}</Text>
              </Row>
            ))}
            {fuel.mpg === null && <Text style={text.muted}>MPG shows after two full fills with the odometer.</Text>}
            <Text
              style={{ color: colors.primary, fontSize: 15, marginTop: 4 }}
              onPress={() => router.push({ pathname: '/fuellog', params: { item: it.name } })}
            >
              See all {fuel.count} fill-ups ›
            </Text>
          </Card>
        </>
      )}

      <Row>
        <Button label="＋ Log" onPress={() => router.push({ pathname: '/add', params: { item: it.name } })} style={{ flex: 1 }} />
        {isVehicle(it) && (
          <Button
            label="⛽ Fuel"
            variant="outline"
            onPress={() => router.push({ pathname: '/fuel', params: { item: it.name } })}
            style={{ flex: 1 }}
          />
        )}
      </Row>

      <Text style={text.heading}>Schedule</Text>
      {schedule.length === 0 && <Text style={text.muted}>No scheduled services yet. Add one below.</Text>}
      {editing ? (
        <ScheduleForm
          meter={m}
          initial={schedule.find((s) => s.service === editing)}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSave={(row) =>
            run(
              () => saveSchedule({ item: it.name, ...row }, editing),
              () => setEditing(null),
            )
          }
          onDelete={() =>
            Alert.alert(`Remove ${editing}?`, 'It comes off the schedule. Past log entries stay.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Remove',
                style: 'destructive',
                onPress: () =>
                  run(
                    () => deleteSchedule(it.name, editing),
                    () => setEditing(null),
                  ),
              },
            ])
          }
        />
      ) : null}
      {logged.map(renderService)}
      {neverLogged.length > 0 && (
        <>
          <Pressable
            onPress={() => setShowNever(!showNever)}
            style={({ pressed }) => [styles.neverHeader, pressed && { opacity: 0.6 }]}
            accessibilityRole="button"
            accessibilityState={{ expanded: showNever }}
          >
            <Text style={[text.body, { fontWeight: '600', flex: 1 }]}>Never logged ({neverLogged.length})</Text>
            <Text style={{ color: colors.muted, fontSize: 18 }}>{showNever ? '⌃' : '⌄'}</Text>
          </Pressable>
          {showNever && (
            <>
              {neverLogged.map(renderService)}
              <Text
                style={{ color: colors.primary, fontSize: 15 }}
                onPress={() => router.push({ pathname: '/starting', params: { item: it.name } })}
              >
                Set starting points for all of these ›
              </Text>
            </>
          )}
        </>
      )}
      {showAdd ? (
        <ScheduleForm
          meter={m}
          busy={busy}
          onCancel={() => setShowAdd(false)}
          onSave={(row) =>
            run(
              () => saveSchedule({ item: it.name, ...row }),
              () => setShowAdd(false),
            )
          }
        />
      ) : (
        <Button label="Add a schedule item" variant="outline" onPress={() => setShowAdd(true)} />
      )}

      <Text style={text.heading}>History</Text>
      {history.length === 0 && <Text style={text.muted}>Nothing logged yet.</Text>}
      {history.some((e) => e.troubleshooting) && <Text style={text.muted}>* Done while troubleshooting, not because it was due.</Text>}
      {byYear(history).map(([year, entries]) => (
        <View key={year} style={{ gap: 8 }}>
          <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
            <Text style={text.h2}>{year}</Text>
            <Text style={text.muted}>{formatCost(work(entries).reduce((t, e) => t + (e.cost ?? 0), 0))} spent</Text>
          </Row>
          {entries.map((e) => (
            <Card
              key={e.id || `${e.date}|${e.service}`}
              onPress={e.id ? () => router.push({ pathname: '/add', params: { id: e.id } }) : undefined}
            >
              <Row style={{ justifyContent: 'space-between' }}>
                <Text
                  style={[text.body, { fontWeight: '600', flex: 1 }, isIssue(e) && !e.resolved && { color: colors.danger }]}
                  numberOfLines={2}
                >
                  {isIssue(e) ? '⚠️ ' : <Text style={{ color: kindColor[kindOf(e, data)] }}>● </Text>}
                  {entryLabel(e)}
                </Text>
                {e.cost && !isIssue(e) ? <Text style={[text.body, { fontWeight: '600' }]}>{formatCost(e.cost)}</Text> : null}
              </Row>
              <Text style={text.muted} numberOfLines={1}>
                {[formatDate(e.date), e.reading !== null && m && formatReading(e.reading, m), !isIssue(e) && e.shop].filter(Boolean).join(' · ')}
                {isIssue(e) ? ` · ${issueStatus(e)}` : ''}
              </Text>
              {/* Notes stay to one line so the list is easy to scan; tap the card for the rest. */}
              {e.notes ? (
                <Text style={text.muted} numberOfLines={1}>
                  {e.notes}
                </Text>
              ) : null}
            </Card>
          ))}
        </View>
      ))}
    </FormScroll>
  );
}

/** Group entries (already newest first) by year. */
function byYear<T extends { date: string }>(entries: T[]): [string, T[]][] {
  const out: [string, T[]][] = [];
  for (const e of entries) {
    const y = e.date.slice(0, 4) || '—';
    const last = out[out.length - 1];
    if (last && last[0] === y) last[1].push(e);
    else out.push([y, [e]]);
  }
  return out;
}

/** Fix one reading in place: new value and/or date. */
function ReadingEditor({
  meter,
  initial,
  busy,
  onSave,
  onCancel,
  onDelete,
  service,
  onOpenService,
}: {
  meter: Meter;
  initial: { reading: number; date: string };
  service?: string;
  onOpenService?: () => void;
  busy: boolean;
  onSave: (reading: number, date: string) => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const [value, setValue] = useState(String(initial.reading));
  const [date, setDate] = useState(initial.date);
  const [err, setErr] = useState<string | null>(null);
  const save = () => {
    const n = parseNumber(value);
    if (n === null || Number.isNaN(n) || n < 0) return setErr('Type the reading as a number.');
    if (!isISODate(date)) return setErr('Date should look like 2026-11-21.');
    setErr(null);
    onSave(n, date);
  };
  return (
    <View style={styles.readingEdit}>
      <Row>
        <View style={{ flex: 1 }}>
          <Field label={meter === 'hours' ? 'Hours' : 'Mileage'} value={value} onChangeText={setValue} keyboardType="number-pad" />
        </View>
        {service ? null : (
          <View style={{ flex: 1 }}>
            <Field label="Date" value={date} onChangeText={setDate} keyboardType="numbers-and-punctuation" />
          </View>
        )}
      </Row>
      {service ? (
        <Text style={text.muted}>
          From {service} on {formatDate(initial.date)}. Saving changes the mileage on that entry.
        </Text>
      ) : null}
      {err ? <Text style={{ color: colors.danger, fontSize: 14 }}>{err}</Text> : null}
      <Row>
        <Button label="Cancel" variant="outline" onPress={onCancel} style={{ flex: 1 }} />
        <Button label="Save" onPress={save} disabled={busy} style={{ flex: 1 }} />
      </Row>
      {service ? (
        onOpenService ? (
          <Text style={{ color: colors.primary, fontSize: 14 }} onPress={onOpenService}>
            Open the service entry ›
          </Text>
        ) : null
      ) : (
        <Text style={{ color: colors.danger, fontSize: 14 }} onPress={onDelete}>
          Delete this reading
        </Text>
      )}
    </View>
  );
}

type ScheduleFields = { service: string; every: number | null; everyMonths: number | null; part: string };

/** Add or edit a schedule row: name, how often, and what to buy. */
function ScheduleForm({
  meter,
  initial,
  busy,
  onSave,
  onCancel,
  onDelete,
}: {
  meter: Meter;
  initial?: ScheduleItem;
  busy: boolean;
  onSave: (r: ScheduleFields) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [svc, setSvc] = useState(initial?.service ?? '');
  const [every, setEvery] = useState(initial?.every != null ? String(initial.every) : '');
  const [months, setMonths] = useState(initial?.everyMonths != null ? String(initial.everyMonths) : '');
  const [part, setPart] = useState(initial?.part ?? '');
  const [err, setErr] = useState<string | null>(null);
  const unit = meter === 'hours' ? 'hours' : 'miles';

  const save = () => {
    const e = meter ? parseNumber(every) : null;
    const mo = parseNumber(months);
    if (!svc.trim()) return setErr('Give the service a name.');
    if (Number.isNaN(e) || Number.isNaN(mo)) return setErr('Use numbers for how often.');
    if (e === null && mo === null) return setErr(meter ? `Add ${unit}, months, or both.` : 'Add how many months.');
    setErr(null);
    onSave({ service: svc.trim(), every: e, everyMonths: mo, part: part.trim() });
  };

  return (
    <Card>
      <Field label="Service name" value={svc} onChangeText={setSvc} placeholder="e.g. Wiper blades" />
      <Row>
        {meter ? (
          <View style={{ flex: 1 }}>
            <Field label={`Every (${unit})`} value={every} onChangeText={setEvery} keyboardType="number-pad" />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          <Field label="Every (months)" value={months} onChangeText={setMonths} keyboardType="number-pad" />
        </View>
      </Row>
      <Field label="Part / spec (optional)" value={part} onChangeText={setPart} placeholder="e.g. 0W-20, filter PH7317" />
      {err ? <Text style={{ color: colors.danger, fontSize: 14 }}>{err}</Text> : null}
      <Row style={{ marginTop: 6 }}>
        <Button label="Cancel" variant="outline" onPress={onCancel} style={{ flex: 1 }} />
        <Button label={initial ? 'Save' : 'Add'} onPress={save} disabled={busy} style={{ flex: 1 }} />
      </Row>
      {onDelete ? (
        <Text style={{ color: colors.danger, fontSize: 14, marginTop: 4 }} onPress={onDelete}>
          Remove from schedule
        </Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  neverHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: colors.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  wrap: { padding: 16, gap: 12, paddingBottom: 40 },
  readingRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8 },
  readingEdit: {
    gap: 8,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  svcRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  svcCard: {
    backgroundColor: colors.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    elevation: 2,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
  },
  chevron: { color: colors.primary, fontSize: 20, width: 18, textAlign: 'center' },
});
