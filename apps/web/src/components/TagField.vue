<script setup lang="ts">
import { computed, ref } from 'vue';
import Icon from './Icon.vue';

const props = defineProps<{
  modelValue: string[];
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: string[]): void;
}>();

const draft = ref('');

const normalized = computed(() => {
  const seen = new Set<string>();
  return props.modelValue
    .map((t) => t.trim())
    .filter((t) => {
      if (!t || seen.has(t)) return false;
      seen.add(t);
      return true;
    });
});

function addTag(raw: string): void {
  const tag = raw.trim().replace(/^#/, '');
  if (!tag) return;
  if (normalized.value.includes(tag)) {
    draft.value = '';
    return;
  }
  emit('update:modelValue', [...props.modelValue, tag]);
  draft.value = '';
}

function removeTag(tag: string): void {
  emit(
    'update:modelValue',
    props.modelValue.filter((t) => t !== tag),
  );
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
    event.preventDefault();
    addTag(draft.value);
  } else if (event.key === 'Backspace' && !draft.value && props.modelValue.length > 0) {
    removeTag(props.modelValue[props.modelValue.length - 1]!);
  }
}
</script>

<template>
  <div class="tag-field">
    <div class="tag-field__box">
      <span v-for="tag in normalized" :key="tag" class="tag-field__tag">
        #{{ tag }}
        <button type="button" class="tag-field__remove" title="移除标签" @click="removeTag(tag)">
          <Icon name="close" :size="11" />
        </button>
      </span>
      <input
        v-model="draft"
        class="tag-field__input"
        type="text"
        placeholder="输入标签后回车"
        @keydown="onKeydown"
        @blur="addTag(draft)"
      />
    </div>
  </div>
</template>

<style scoped>
.tag-field__box {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  align-items: center;
  padding: 6px 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-s);
  background: var(--surface);
  transition: border-color var(--transition-fast);
}

.tag-field__box:focus-within {
  border-color: var(--accent);
}

.tag-field__tag {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px 6px 2px 8px;
  border-radius: var(--radius-full);
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
}

.tag-field__remove {
  display: inline-flex;
  padding: 1px;
  border-radius: var(--radius-full);
  color: inherit;
  opacity: 0.65;
}

.tag-field__remove:hover {
  opacity: 1;
  background: rgb(0 0 0 / 0.08);
}

.tag-field__input {
  flex: 1;
  min-width: 110px;
  padding: 2px;
  border: none;
  outline: none;
  background: transparent;
  font-size: 13px;
}
</style>
