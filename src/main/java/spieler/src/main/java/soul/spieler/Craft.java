package soul.spieler;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Works out which things have to be made first. Knows nothing of Minecraft either. */
public final class Craft {
	/** Every ingredient is a list of things that fit there. */
	public record Recipe(Object id, String makes, int count, List<List<String>> needs, boolean big) {
	}

	public record Job(Recipe recipe, int times) {
	}

	public static final class Plan {
		public final List<Job> jobs = new ArrayList<>();
		public final Map<String, Integer> missing = new LinkedHashMap<>();
		public boolean big;
	}

	private final Map<String, List<Recipe>> by = new HashMap<>();

	public Craft(Iterable<Recipe> recipes) {
		for (Recipe r : recipes) if (!r.needs.isEmpty()) by.computeIfAbsent(r.makes, k -> new ArrayList<>()).add(r);
	}

	public boolean knows(String what) {
		return by.containsKey(what);
	}

	/** @param more how many are to be made in addition to what is there */
	public Plan plan(String what, int more, Map<String, Integer> have) {
		Plan best = null;
		for (Recipe r : by.getOrDefault(what, List.of())) {
			Plan p = new Plan();
			make(r, more, new HashMap<>(have), p, new HashSet<>(Set.of(what)));
			if (best == null || lacking(p) < lacking(best) || lacking(p) == lacking(best) && p.jobs.size() < best.jobs.size()) best = p;
			if (p.missing.isEmpty() && p.jobs.size() == 1) break;
		}
		return best;
	}

	private static int lacking(Plan p) {
		int n = 0;
		for (int v : p.missing.values()) n += v;
		return n;
	}

	private void make(Recipe r, int more, Map<String, Integer> have, Plan p, Set<String> busy) {
		int times = (more + r.count - 1) / r.count;
		Map<List<String>, Integer> need = new LinkedHashMap<>();
		for (List<String> n : r.needs) need.merge(n, times, Integer::sum);
		for (Map.Entry<List<String>, Integer> e : need.entrySet()) {
			int left = e.getValue();
			List<String> any = new ArrayList<>(e.getKey());
			any.sort((a, b) -> have.getOrDefault(b, 0) - have.getOrDefault(a, 0));
			for (String a : any) {
				int take = Math.min(left, have.getOrDefault(a, 0));
				if (take > 0) have.merge(a, -take, Integer::sum);
				left -= take;
			}
			if (left <= 0) continue;
			Plan sub = null;
			String chosen = null;
			for (String a : e.getKey()) for (Recipe q : by.getOrDefault(a, List.of())) {
				if (busy.contains(a) || busy.size() > 6) continue;
				Plan t = new Plan();
				Set<String> deeper = new HashSet<>(busy);
				deeper.add(a);
				make(q, left, new HashMap<>(have), t, deeper);
				if (sub == null || lacking(t) < lacking(sub)) {
					sub = t;
					chosen = a;
				}
				if (t.missing.isEmpty()) break;
			}
			if (sub != null && (sub.missing.isEmpty() || lacking(sub) <= left * 9 && !raw(e.getKey()))) {
				for (Job j : sub.jobs) {
					p.jobs.add(j);
					used(j, have);
				}
				p.big |= sub.big;
				sub.missing.forEach((k, v) -> p.missing.merge(k, v, Integer::sum));
				have.merge(chosen, -left, Integer::sum);
			} else p.missing.merge(word(e.getKey()), left, Integer::sum);
		}
		p.jobs.add(new Job(r, times));
		p.big |= r.big;
	}

	/** What a job takes from and puts into the pockets. */
	private static void used(Job j, Map<String, Integer> have) {
		for (List<String> n : j.recipe.needs) {
			int left = j.times;
			for (String a : n) {
				int take = Math.min(left, Math.max(0, have.getOrDefault(a, 0)));
				have.merge(a, -take, Integer::sum);
				left -= take;
			}
		}
		have.merge(j.recipe.makes, j.times * j.recipe.count, Integer::sum);
	}

	/** Things you dig or smelt. Blocks of iron can be made from ingots and ingots from blocks: that leads nowhere. */
	private static boolean raw(List<String> names) {
		for (String n : names) if (n.endsWith("_ingot") || n.endsWith("diamond") || n.endsWith("emerald") || n.endsWith("coal") || n.endsWith("redstone") || n.endsWith("lapis_lazuli") || n.endsWith("_log") || n.endsWith("cobblestone")) return true;
		return false;
	}

	static String word(List<String> names) {
		if (names.size() == 1) return names.get(0);
		String tail = names.get(0);
		for (String n : names) while (!tail.isEmpty() && !n.endsWith(tail)) tail = tail.contains("_") ? tail.substring(tail.indexOf('_') + 1) : "";
		return tail.length() > 2 ? names.get(0) + " (oder ein anderes " + tail + ")" : names.get(0) + " (oder " + names.get(1) + ")";
	}
}
