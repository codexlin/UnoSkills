import { cleanup, computed, effect, keymap, List, Scroll, signal, View, type InputRef } from "nsh";
import { CheckControl, textSize } from "../components";
import type { ScreenProps } from "../shared";
import { visibleVerticalScrollbar } from "../theme";
import { Action, Choice, Feedback, Field, Footer, Header, Label, actions, confirm, padding, row, viewport } from "./controls";
import { load, operation, toggle } from "./state";
import { request, type Stack, type StackFormData, type StackLibrarySkill } from "./host";
import { selectedSkillCount, skillMatches, strings } from "./strings";

type FormProps = { screen: ScreenProps; saved: (stack: Stack) => void };
type SkillKind = StackLibrarySkill["kind"];
type SelectionRow = { key: string; name: string; detail: string; removed?: boolean; missing?: boolean; toggle: () => void };

export function StackEditor(props: FormProps & { stack?: Stack }) {
  const screen = props.screen;
  const t = () => strings(screen.locale);
  const original = props.stack;
  const op = operation(screen);
  const reload = signal(0);
  const library = load(() => {
    if (!screen.active) return;
    void screen.revision;
    void reload();
    return request("stack.library", original ? { members: original.skills } : null);
  }, true);
  const name = signal(original?.name ?? "");
  const author = signal(original?.author ?? "");
  const description = signal(original?.description ?? "");
  const tags = signal(original?.tags.join(", ") ?? "");
  const details = signal(false);
  const query = signal("");
  const source = signal<"all" | SkillKind>("all");
  const width = signal(960);
  const selectionOpen = signal(true);
  const narrow = () => width() < 700;
  const added = signal<ReadonlyMap<string, StackLibrarySkill>>(new Map());
  const removed = signal<ReadonlySet<number>>(new Set());
  const inventory = computed(() => new Map(library().data?.map((skill) => [skill.id, skill])));
  const sourceLabel = (kind: SkillKind) => kind === "local" ? t().localSkillSource : "Git";
  const skills = computed(() => {
    const terms = query().trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const kind = source();
    return (library().data ?? []).filter((skill) => {
      if (kind !== "all" && skill.kind !== kind) return false;
      const searchable = [skill.name, skill.slug, skill.description ?? "", ...skill.tags].map((value) => value.toLocaleLowerCase());
      return terms.every((term) => searchable.some((value) => value.includes(term)));
    });
  });
  const missing = computed(() => [...added().keys()].some((id) => !inventory().has(id)));
  const count = () => (original?.skills.length ?? 0) - removed().size + added().size;
  const ready = () => name().trim().length > 0 && count() > 0 && !missing() && !library().pending && !op.busy();
  const rowHeight = () => textSize(screen.theme, 50);
  const panel = () => ({
    ...viewport, backgroundColor: screen.theme.surface,
    borderWidth: 1, borderColor: screen.theme.border, borderRadius: screen.theme.panel.radius,
  });

  function choose(skill: StackLibrarySkill, checked: boolean) {
    if (skill.existing_indices.length) {
      const next = new Set(removed());
      for (const index of skill.existing_indices) {
        if (checked) next.delete(index);
        else next.add(index);
      }
      removed.set(next);
      return;
    }
    const next = new Map(added());
    if (checked) next.set(skill.id, skill);
    else next.delete(skill.id);
    added.set(next);
  }

  const selected = computed(() => {
    const past: SelectionRow[] = (original?.skills ?? []).map((member, index) => ({
      key: `original-${index}`, name: member.name, detail: member.source,
      removed: removed().has(index),
      toggle: () => removed.set(toggle(removed(), index, !removed().has(index))),
    }));
    const newRows: SelectionRow[] = [...added()].map(([id, cached]) => {
      const current = inventory().get(id);
      const skill = current ?? cached;
      return {
        key: id, name: skill.name, detail: current ? sourceLabel(skill.kind) : t().removedFromLibrary,
        missing: !current,
        toggle: () => choose(cached, false),
      };
    });
    return [...past.filter((member) => !member.removed), ...newRows, ...past.filter((member) => member.removed)];
  });
  const selectionHeaderHeight = () => textSize(screen.theme, 48);
  const selectionHeight = () => selectionHeaderHeight() + (selectionOpen()
    ? Math.max(1, Math.min(2, selected().length)) * rowHeight()
    : 0);

  function cancel() {
    if (op.busy()) return;
    screen.navigate(original ? {
      page: "stacks", stackId: original.id, source: "Local",
      projectId: screen.route.projectId, scopePath: screen.route.scopePath, agentKey: screen.route.agentKey,
    } : { page: "stacks", source: "Local" });
  }

  function save() {
    if (!ready()) return;
    const data: StackFormData = {
      name: name().trim(), author: author().trim(), description: description().trim(),
      tags: [...new Set(tags().split(/[,，、]/).map((tag) => tag.trim()).filter(Boolean))], skill_ids: [...added().keys()],
    };
    return op.run(() => original
      ? request("stack.edit", { ...data, stack_id: original.id, previous: original, remove_indices: [...removed()] })
      : request("stack.create", data),
    (stack) => {
      props.saved(stack);
      screen.notify(t().saved, "success");
    });
  }

  let search: InputRef | undefined;
  effect(() => {
    if (!screen.active) return;
    cleanup(keymap.bind({
      "mod+s": () => { void save(); },
      "mod+k": () => search?.focus(),
    }, { when: "always" }));
    cleanup(keymap.bind("escape", cancel, { when: "notEditing" }));
  });

  return <>
    <Header theme={screen.theme} title={original ? t().edit : t().create}>
      <Action theme={screen.theme} label={t().cancel} ghost disabled={op.busy()} run={cancel} />
    </Header>
    <View style={{ ...viewport, ...padding }} onLayout={({ bounds }) => {
      if (bounds.size.width > 0) width.set(bounds.size.width);
    }}>
      <View style={{ ...row, alignItems: "flex-end", flexShrink: 0 }}>
        <View style={{ flex: 1, minWidth: 0, maxWidth: 504 }}>
          <Field theme={screen.theme} label={t().name} placeholder={t().namePlaceholder} value={name()} update={name.set} />
        </View>
        <View style={{ alignSelf: "flex-end", paddingBottom: 2 }}>
          <Action theme={screen.theme} label={details() ? t().hideStackDetails : t().stackDetails}
            selected={details()} run={() => details.set(!details())} />
        </View>
      </View>
      <If when={details()}>
        <View style={{ ...actions, flexShrink: 0, alignItems: "flex-start" }}>
          <View style={{ flex: 1, minWidth: 140, flexBasis: 140 }}>
            <Field theme={screen.theme} label={t().author} placeholder={t().authorPlaceholder} value={author()} update={author.set} compact />
          </View>
          <View style={{ flex: 1, minWidth: 140, flexBasis: 140 }}>
            <Field theme={screen.theme} label={t().tags} value={tags()} update={tags.set} compact />
          </View>
          <View style={{ flex: 2, minWidth: 180, flexBasis: 180 }}>
            <Field theme={screen.theme} label={t().description} placeholder={t().descriptionPlaceholder} value={description()} update={description.set} compact />
          </View>
        </View>
      </If>
      <View style={{ ...viewport, gap: 12, flexDirection: narrow() ? "column-reverse" : "row" }}>
        <View style={{ ...panel(), flex: 2 }}>
          <View style={{ gap: 8, padding: 10, flexShrink: 0, borderBottomWidth: 1, borderColor: screen.theme.border }}>
            <View style={row}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Label theme={screen.theme} label={t().managedSkills} weight="600" />
              </View>
              <If when={library().data}>
                <Label theme={screen.theme} label={skillMatches(screen.locale, skills().length, library().data?.length ?? 0)} muted lines={1} />
              </If>
              <Action theme={screen.theme} label={t().refresh} glyph="refresh-cw" ghost compact iconOnly
                disabled={library().pending || op.busy()} run={() => reload.update((value) => value + 1)} />
            </View>
            <View style={row}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Field theme={screen.theme} label={t().searchSkills} value={query()} update={query.set} search compact
                  receiveRef={(element) => { search = element; }} />
              </View>
              <Choice theme={screen.theme} label={t().allSkillSources} value={source()} compact
                options={[{ value: "all", title: t().allSkillSources },
                  { value: "git", title: sourceLabel("git") }, { value: "local", title: sourceLabel("local") }]}
                choose={(value) => source.set(value as ReturnType<typeof source>)} />
            </View>
            <Feedback theme={screen.theme} label={t().loading} pending={library().pending} error={library().error} />
          </View>
          <If when={skills().length > 0} else={
            <If when={!library().pending && !library().error}>
              <View style={{ padding: 12 }}>
                <Label theme={screen.theme} label={library().data?.length ? t().noSkills : t().noLibrarySkills} muted />
              </View>
            </If>
          }>
            <List each={skills()} estimatedItemSize={rowHeight()} keyExtractor={(skill) => skill.id}
              style={viewport} scrollbar={visibleVerticalScrollbar}>
              {(item) => {
                const checked = () => added().has(item().id) || item().existing_indices.some((index) => !removed().has(index));
                return <CheckControl theme={screen.theme} checked={checked()} accessibilityLabel={item().name}
                  onChange={(checked) => choose(item(), checked)} disabled={op.busy()}
                  style={{ ...row, height: rowHeight(), paddingLeft: 10, paddingRight: 18, borderBottomWidth: 1,
                    borderColor: screen.theme.border, backgroundColor: checked() ? screen.theme.accent : screen.theme.surface }}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Label theme={screen.theme} label={item().name} title={item().name} lines={1} weight="600"
                      color={checked() ? screen.theme.onAccent : screen.theme.panel.foreground} />
                    <If when={item().description}>{(value) =>
                      <Label theme={screen.theme} label={value()} title={value()} lines={1} muted
                        color={checked() ? screen.theme.onAccent : undefined} />
                    }</If>
                  </View>
                  <View style={{ flexShrink: 0 }}>
                    <Label theme={screen.theme} label={sourceLabel(item().kind)} muted
                      color={checked() ? screen.theme.onAccent : undefined} />
                  </View>
                </CheckControl>;
              }}
            </List>
          </If>
        </View>
        <View style={{ ...panel(), flex: narrow() ? undefined : 1, flexShrink: 0,
          height: narrow() ? selectionHeight() : undefined }}>
          <View style={{ ...row, justifyContent: "space-between", padding: 10, flexShrink: 0,
            minHeight: narrow() ? selectionHeaderHeight() : undefined,
            borderBottomWidth: 1, borderColor: screen.theme.border }}>
            <Label theme={screen.theme} label={t().selectedSkills} weight="600" />
            <Label theme={screen.theme} label={String(count())} muted lines={1} />
            <If when={narrow()}>
              <Action theme={screen.theme} label={selectionOpen() ? t().hideSelection : t().showSelection}
                ghost compact run={() => selectionOpen.set(!selectionOpen())} />
            </If>
          </View>
          <If when={!narrow() || selectionOpen()}>
            <If when={selected().length > 0} else={
              <View style={{ padding: 12 }}>
                <Label theme={screen.theme} label={t().emptySelection} muted />
              </View>
            }>
              <List each={selected()} estimatedItemSize={rowHeight()} keyExtractor={(member) => member.key}
                scrollbar={visibleVerticalScrollbar} style={viewport}>
                {(item) => <View style={{ ...row, paddingLeft: 10, paddingRight: 18, height: rowHeight(),
                  borderBottomWidth: 1, borderColor: screen.theme.border }}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Label theme={screen.theme} label={item().name} title={item().name} weight="600" muted={item().removed} lines={1} />
                    <Label theme={screen.theme} label={item().detail} title={item().detail} muted lines={1}
                      color={item().missing ? screen.theme.warning : undefined} />
                  </View>
                  <Action theme={screen.theme} label={item().removed ? t().restoreMember : t().removeMember}
                    accessibilityLabel={`${item().removed ? t().restoreMember : t().removeMember} ${item().name}`}
                    ghost compact disabled={op.busy()} run={() => item().toggle()} />
                </View>}
              </List>
            </If>
          </If>
        </View>
      </View>
      <If when={op.error()}>{(error) => <Feedback theme={screen.theme} label={t().working} error={error()} />}</If>
    </View>
    <Footer theme={screen.theme}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Label theme={screen.theme} label={missing() ? t().removeUnavailable : selectedSkillCount(screen.locale, count())}
          muted color={missing() ? screen.theme.warning : undefined} />
      </View>
      <Action theme={screen.theme} label={t().saveStack} glyph="check" primary pending={op.busy()} disabled={!ready()} run={save} />
    </Footer>
  </>;
}

export function StackImport(props: FormProps) {
  const screen = props.screen;
  const t = () => strings(screen.locale);
  const op = operation(screen);
  const toml = signal("");

  function cancel() {
    if (!op.busy()) screen.navigate({ page: "stacks", source: "Local" });
  }

  function chooseFile() {
    return op.run(async () => {
      const path = await request("dialog.open", { title: t().openFile, extensions: ["toml"] });
      return path ? request("stack.read_toml", { path }) : null;
    }, (text) => { if (text !== null) toml.set(text); });
  }

  function preview() {
    const raw = toml();
    if (!raw.trim()) return;
    return op.run(async () => {
      const { stack, previous } = await request("stack.preview_import", { toml: raw });
      if (toml() !== raw || !screen.active) return;
      const description = [
        `${t().includedSkills} (${stack.skills.length})`,
        ...stack.skills.slice(0, 5).map((member) => member.name),
        ...(stack.skills.length > 5 ? ["…"] : []),
        ...(previous ? ["", t().replaceImport] : []),
      ].join("\n");
      if (!await confirm(screen, stack.name, t().import, description, previous !== null)) return;
      return request("stack.import", { toml: raw, previous });
    }, (stack) => {
      if (!stack) return;
      props.saved(stack);
      screen.notify(t().imported, "success");
    });
  }

  return <>
    <Header theme={screen.theme} title={t().import}>
      <Action theme={screen.theme} label={t().cancel} ghost disabled={op.busy()} run={cancel} />
    </Header>
    <Scroll style={viewport}>
      <View style={{ width: "100%", maxWidth: 720, minWidth: 0, ...padding }}>
        <View style={actions}>
          <View style={{ flex: 1, minWidth: 0, flexBasis: 180 }}>
            <Label theme={screen.theme} label={t().importDescription} muted size={screen.theme.fontSize} />
          </View>
          <Action theme={screen.theme} label={t().openFile} compact run={chooseFile} disabled={op.busy()} />
        </View>
        <Field theme={screen.theme} label={t().pasteToml} placeholder={t().pasteToml} hideLabel
          value={toml()} update={toml.set} multiline mono height={280} />
        <Feedback theme={screen.theme} label={t().working} error={op.error()} />
        <View style={{ ...actions, justifyContent: "flex-end" }}>
          <Action theme={screen.theme} label={t().previewImport} primary pending={op.busy()} disabled={!toml().trim()} run={preview} />
        </View>
      </View>
    </Scroll>
  </>;
}
