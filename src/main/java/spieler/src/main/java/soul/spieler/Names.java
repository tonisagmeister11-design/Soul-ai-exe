package soul.spieler;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.Predicate;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.Component;
import net.minecraft.world.entity.Entity;

/** Finds what is meant: the game's own name (oak_log), the name on the screen (Eichenstamm) or a whole group (Holz). */
final class Names {
	/** Things that fall out of a block of another name. */
	private static final Map<String, List<String>> FROM = Map.ofEntries(Map.entry("cobblestone", List.of("stone", "cobblestone")), Map.entry("cobbled_deepslate", List.of("deepslate", "cobbled_deepslate")), Map.entry("coal", List.of("coal_ore", "deepslate_coal_ore")), Map.entry("raw_iron", List.of("iron_ore", "deepslate_iron_ore")), Map.entry("raw_copper", List.of("copper_ore", "deepslate_copper_ore")), Map.entry("raw_gold", List.of("gold_ore", "deepslate_gold_ore")), Map.entry("gold_nugget", List.of("nether_gold_ore")), Map.entry("diamond", List.of("diamond_ore", "deepslate_diamond_ore")), Map.entry("emerald", List.of("emerald_ore", "deepslate_emerald_ore")), Map.entry("lapis_lazuli", List.of("lapis_ore", "deepslate_lapis_ore")), Map.entry("redstone", List.of("redstone_ore", "deepslate_redstone_ore")), Map.entry("quartz", List.of("nether_quartz_ore")), Map.entry("flint", List.of("gravel")), Map.entry("clay_ball", List.of("clay")), Map.entry("dirt", List.of("dirt", "grass_block")), Map.entry("wheat_seeds", List.of("short_grass", "grass")), Map.entry("glowstone_dust", List.of("glowstone")), Map.entry("snowball", List.of("snow", "snow_block")), Map.entry("apple", List.of("oak_leaves")), Map.entry("melon_slice", List.of("melon")), Map.entry("iron_ore", List.of("iron_ore", "deepslate_iron_ore")), Map.entry("coal_ore", List.of("coal_ore", "deepslate_coal_ore")), Map.entry("diamond_ore", List.of("diamond_ore", "deepslate_diamond_ore")), Map.entry("gold_ore", List.of("gold_ore", "deepslate_gold_ore")), Map.entry("copper_ore", List.of("copper_ore", "deepslate_copper_ore")), Map.entry("redstone_ore", List.of("redstone_ore", "deepslate_redstone_ore")), Map.entry("lapis_ore", List.of("lapis_ore", "deepslate_lapis_ore")), Map.entry("emerald_ore", List.of("emerald_ore", "deepslate_emerald_ore")));
	private static final Map<String, List<String>> GROUPS = Map.ofEntries(Map.entry("holz", List.of("_log", "_stem")), Map.entry("wood", List.of("_log", "_stem")), Map.entry("log", List.of("_log", "_stem")), Map.entry("logs", List.of("_log", "_stem")), Map.entry("baum", List.of("_log", "_stem")), Map.entry("bäume", List.of("_log", "_stem")), Map.entry("tree", List.of("_log", "_stem")), Map.entry("baumstamm", List.of("_log", "_stem")), Map.entry("baumstämme", List.of("_log", "_stem")), Map.entry("stamm", List.of("_log", "_stem")), Map.entry("stämme", List.of("_log", "_stem")), Map.entry("bretter", List.of("_planks")), Map.entry("holzbretter", List.of("_planks")), Map.entry("planks", List.of("_planks")), Map.entry("wolle", List.of("_wool")), Map.entry("wool", List.of("_wool")), Map.entry("bett", List.of("_bed")), Map.entry("bed", List.of("_bed")), Map.entry("erz", List.of("_ore")), Map.entry("erze", List.of("_ore")), Map.entry("ore", List.of("_ore")), Map.entry("ores", List.of("_ore")), Map.entry("blätter", List.of("_leaves")), Map.entry("leaves", List.of("_leaves")), Map.entry("tür", List.of("_door")), Map.entry("door", List.of("_door")), Map.entry("zaun", List.of("_fence")), Map.entry("fence", List.of("_fence")));
	private static final Map<String, String> WORDS = Map.ofEntries(Map.entry("kohle", "coal"), Map.entry("eisen", "iron_ingot"), Map.entry("iron", "iron_ingot"), Map.entry("gold", "gold_ingot"), Map.entry("diamanten", "diamond"), Map.entry("diamonds", "diamond"), Map.entry("steine", "cobblestone"), Map.entry("bruchstein", "cobblestone"), Map.entry("erde", "dirt"), Map.entry("werkbank", "crafting_table"), Map.entry("workbench", "crafting_table"), Map.entry("ofen", "furnace"), Map.entry("truhe", "chest"), Map.entry("kiste", "chest"), Map.entry("stöcke", "stick"), Map.entry("sticks", "stick"), Map.entry("fackeln", "torch"), Map.entry("torches", "torch"), Map.entry("holzspitzhacke", "wooden_pickaxe"), Map.entry("steinspitzhacke", "stone_pickaxe"), Map.entry("eisenspitzhacke", "iron_pickaxe"));
	private static final Map<String, Set<String>> SHOWN = new HashMap<>();
	private static Set<String> blocks, items;

	private Names() {
	}

	private static void learn() {
		if (items != null) return;
		blocks = new TreeSet<>();
		items = new TreeSet<>();
		BuiltInRegistries.BLOCK.forEach(b -> {
			blocks.add(Api.id(b));
			SHOWN.computeIfAbsent(b.getName().getString().toLowerCase(Locale.ROOT), k -> new LinkedHashSet<>()).add(Api.id(b));
		});
		BuiltInRegistries.ITEM.forEach(i -> {
			items.add(Api.id(i));
			SHOWN.computeIfAbsent(Component.translatable(i.getDescriptionId()).getString().toLowerCase(Locale.ROOT), k -> new LinkedHashSet<>()).add(Api.id(i));
		});
	}

	static String tidy(String s) {
		return s.trim().toLowerCase(Locale.ROOT).replaceFirst("[;,|(].*$", "").replaceFirst("^\\d+ *(x|×|mal)? +", "").trim().replaceFirst("^minecraft:", "").replaceAll("^(der|die|das|ein|eine|einen|the|a|an) ", "");
	}

	private static Set<String> find(String word, Set<String> all) {
		learn();
		String w = tidy(word), id = w.replace(' ', '_').replace('-', '_');
		Set<String> out = new LinkedHashSet<>();
		if (all.contains(id)) return Set.of(id);
		if (id.endsWith("s") && all.contains(id.substring(0, id.length() - 1))) return Set.of(id.substring(0, id.length() - 1));
		if (GROUPS.containsKey(w)) for (String n : all) for (String end : GROUPS.get(w)) if (n.endsWith(end) && !n.startsWith("stripped_") && !n.equals("mushroom_stem") && !n.startsWith("potted") && !n.startsWith("attached")) out.add(n);
		if (out.isEmpty() && WORDS.containsKey(w) && all.contains(WORDS.get(w))) out.add(WORDS.get(w));
		if (out.isEmpty() && SHOWN.containsKey(w)) for (String n : SHOWN.get(w)) if (all.contains(n)) out.add(n);
		if (out.isEmpty() && w.length() > 2) {
			String best = null;
			for (var e : SHOWN.entrySet()) if (e.getKey().contains(w) && e.getValue().stream().anyMatch(all::contains) && (best == null || e.getKey().length() < best.length())) best = e.getKey();
			if (best != null) for (String n : SHOWN.get(best)) if (all.contains(n)) out.add(n);
		}
		if (out.isEmpty() && id.matches("(wooden|wood|holz)_.+")) return find(id.substring(id.indexOf('_') + 1), all);
		if (out.isEmpty()) throw new Game.Trouble("„" + word + "“ gibt es in Minecraft " + Api.version() + " nicht." + like(id, all));
		return out;
	}

	private static String like(String id, Set<String> all) {
		List<String> l = new ArrayList<>(all);
		l.removeIf(n -> differ(id, n) > Math.max(2, id.length() / 3) && !(id.length() > 3 && n.contains(id)));
		l.sort(java.util.Comparator.comparingInt((String n) -> differ(id, n)).thenComparing(n -> n));
		if (l.size() > 6) l = l.subList(0, 6);
		return l.isEmpty() ? " Nimm den englischen Namen, zum Beispiel oak_log." : " Ähnlich heißen: " + String.join(", ", l) + ".";
	}

	/** How many letters have to be changed to turn one word into the other. */
	private static int differ(String a, String b) {
		int[] row = new int[b.length() + 1];
		for (int j = 0; j < row.length; j++) row[j] = j;
		for (int i = 1; i <= a.length(); i++) {
			int old = row[0];
			row[0] = i;
			for (int j = 1; j < row.length; j++) {
				int now = Math.min(Math.min(row[j], row[j - 1]) + 1, old + (a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1));
				old = row[j];
				row[j] = now;
			}
		}
		return row[b.length()];
	}

	static Set<String> items(String word) {
		return find(word, all(true));
	}

	private static Set<String> all(boolean item) {
		learn();
		return item ? items : blocks;
	}

	static Set<String> blocks(String word) {
		return find(word, all(false));
	}

	/** Which blocks have to be dug to get this? */
	/** Does it come out of a block that is dug, like coal or cobblestone? */
	static boolean dug(String id) {
		learn();
		return FROM.containsKey(id) || id.endsWith("_log") || id.endsWith("_stem") || id.equals("sand") || id.equals("dirt");
	}

	static Set<String> sources(String word) {
		learn();
		Set<String> want;
		try {
			want = items(word);
		} catch (Game.Trouble e) {
			return blocks(word);
		}
		Set<String> out = new LinkedHashSet<>();
		for (String w : want) {
			if (w.equals("iron_ingot")) w = "raw_iron";
			if (w.equals("gold_ingot")) w = "raw_gold";
			if (w.equals("copper_ingot")) w = "raw_copper";
			if (FROM.containsKey(w)) out.addAll(FROM.get(w));
			else if (blocks.contains(w)) out.add(w);
		}
		out.retainAll(blocks);
		if (out.isEmpty()) throw new Game.Trouble("„" + word + "“ kann man nicht abbauen. Vielleicht craften, schmelzen oder von einem Tier holen?");
		return out;
	}

	/** Animals, monsters and players: by kind or by name. */
	static Predicate<Entity> living(String word) {
		String w = tidy(word), id = w.replace(' ', '_');
		if (w.matches("monster|monsters|gegner|feinde?|mobs?|hostile")) return Game::bad;
		if (w.matches("spieler|player|players|mensch")) return Game::person;
		return e -> {
			if (!(e instanceof net.minecraft.world.entity.LivingEntity)) return false;
			String kind = Api.id(e), shown = e.getType().getDescription().getString().toLowerCase(Locale.ROOT), name = e.getName().getString().toLowerCase(Locale.ROOT);
			return kind.equals(id) || id.equals(kind + "s") || shown.equals(w) || name.equals(w) || w.length() > 3 && (shown.startsWith(w) || w.startsWith(shown) && shown.length() > 2);
		};
	}
}
