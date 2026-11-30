<script lang="ts">
	import Placeholder from '#lib/components/Placeholder.svelte';
	import { navItems } from '#lib/nav.ts';
</script>

<Placeholder item={navItems.find((i) => i.href === '/settings')!} />
