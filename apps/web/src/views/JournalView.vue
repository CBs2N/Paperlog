<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import EntryList from '@/components/EntryList.vue';
import EntryEditor from '@/components/EntryEditor.vue';
import StatsPanel from '@/components/StatsPanel.vue';
import Icon from '@/components/Icon.vue';
import { useEntriesStore } from '@/stores/entries';

const entries = useEntriesStore();
const editorRef = ref<InstanceType<typeof EntryEditor> | null>(null);
const statsOpen = ref(window.innerWidth >= 1280);

async function flush(): Promise<void> {
  await editorRef.value?.flush();
}

onMounted(() => window.addEventListener('paperlog:save', flush));
onUnmounted(() => window.removeEventListener('paperlog:save', flush));
</script>

<template>
  <div class="journal" :class="{ 'journal--stats': statsOpen }">
    <aside class="journal__list">
      <EntryList />
    </aside>
    <section class="journal__editor">
      <EntryEditor v-if="entries.activeEntry" ref="editorRef" />
      <div v-else class="journal__placeholder">
        <Icon name="pen" :size="30" />
        <p>选择一篇日记，或写下新的今天。</p>
      </div>
    </section>
    <button
      type="button"
      class="journal__stats-toggle btn btn--icon"
      :title="statsOpen ? '收起统计' : '显示统计'"
      @click="statsOpen = !statsOpen"
    >
      <Icon name="chart" :size="17" />
    </button>
    <aside v-if="statsOpen" class="journal__stats">
      <StatsPanel />
    </aside>
  </div>
</template>

<style scoped>
.journal {
  position: relative;
  display: grid;
  grid-template-columns: var(--list-w) minmax(0, 1fr);
  height: 100vh;
  height: 100dvh;
  min-height: 0;
}

.journal--stats {
  grid-template-columns: var(--list-w) minmax(0, 1fr) 280px;
}

.journal__list {
  min-height: 0;
  overflow: hidden;
  border-right: 1px solid var(--border);
}

.journal__editor {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.journal__stats {
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  border-left: 1px solid var(--border);
  background: var(--surface);
}

.journal__stats-toggle {
  display: none;
}

.journal__placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: var(--text-3);
}

@media (min-width: 900px) and (max-width: 1279px) {
  .journal--stats {
    grid-template-columns: var(--list-w) minmax(0, 1fr);
  }

  .journal__stats-toggle {
    position: absolute;
    top: var(--space-3);
    right: var(--space-3);
    z-index: 12;
    display: inline-flex;
    background: var(--surface);
  }

  .journal__stats {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: 10;
    width: 280px;
    box-shadow: var(--shadow-pop);
  }
}

@media (max-width: 899px) {
  .journal,
  .journal--stats {
    display: block;
    height: 100%;
  }

  .journal__list {
    height: 100%;
    border-right: none;
  }

  .journal__editor,
  .journal__stats,
  .journal__stats-toggle {
    display: none;
  }
}
</style>
