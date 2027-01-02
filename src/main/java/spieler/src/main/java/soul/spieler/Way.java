package soul.spieler;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.PriorityQueue;

/** Finds a way on foot: walking, jumping, dropping, swimming, climbing, and if needed digging, bridging and pillaring. */
public final class Way {
	public interface Goal {
		boolean done(int x, int y, int z);

		double guess(int x, int y, int z);
	}

	/** One step: dig these blocks away, perhaps put one down, then be at x, y, z. */
	public static final class Step {
		public final int x, y, z;
		public final List<int[]> dig;
		public final int[] put;
		public final boolean up;

		Step(int x, int y, int z, List<int[]> dig, int[] put, boolean up) {
			this.x = x;
			this.y = y;
			this.z = z;
			this.dig = dig;
			this.put = put;
			this.up = up;
		}

		@Override
		public String toString() {
			return x + "," + y + "," + z + (dig.isEmpty() ? "" : " -" + dig.size()) + (put == null ? "" : " +1");
		}
	}

	public static final class Result {
		public final List<Step> steps = new ArrayList<>();
		public boolean complete;
		public int seen;
	}

	private static final class Node {
		final int x, y, z;
		double cost, total;
		int used;
		Node from;
		Step step;
		boolean closed;

		Node(int x, int y, int z) {
			this.x = x;
			this.y = y;
			this.z = z;
		}
	}

	private record Open(Node node, double total) {
	}

	private static final int[][] SIDES = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};
	private static final double PUT = 4, FALL = 0.6;

	private final Grid g;
	private final boolean dig;
	private final Runnable breath;
	private final Map<Long, Node> nodes = new HashMap<>();
	private final PriorityQueue<Open> open = new PriorityQueue<>((a, b) -> Double.compare(a.total, b.total));

	private Way(Grid g, boolean dig, Runnable breath) {
		this.g = g;
		this.dig = dig;
		this.breath = breath;
	}

	/** @param breath is called now and then, so that the game does not stand still during a long search */
	public static Result find(Grid g, int x, int y, int z, Goal goal, boolean dig, int limit, Runnable breath) {
		return new Way(g, dig, breath).search(x, y, z, goal, limit);
	}

	public static Goal at(int x, int y, int z, double near) {
		return new Goal() {
			@Override
			public boolean done(int a, int b, int c) {
				double dx = a - x, dy = b - y, dz = c - z;
				return near < 1 ? dx == 0 && dy == 0 && dz == 0 : dx * dx + dy * dy + dz * dz <= near * near;
			}

			@Override
			public double guess(int a, int b, int c) {
				return Math.max(0, far(a - x, b - y, c - z) - (near < 1 ? 0 : near));
			}
		};
	}

	/** Near in the flat, at any height: for places far away of which only x and z are known. */
	public static Goal column(int x, int z, double near) {
		return new Goal() {
			@Override
			public boolean done(int a, int b, int c) {
				return Math.hypot(a - x, c - z) <= Math.max(near, 0.5);
			}

			@Override
			public double guess(int a, int b, int c) {
				return Math.max(0, far(a - x, 0, c - z) - near);
			}
		};
	}

	static double far(double dx, double dy, double dz) {
		dx = Math.abs(dx);
		dz = Math.abs(dz);
		return Math.max(dx, dz) + 0.414 * Math.min(dx, dz) + Math.abs(dy) * 0.8;
	}

	private static long key(int x, int y, int z) {
		return ((long) (x & 0x3FFFFFF) << 38) | ((long) (z & 0x3FFFFFF) << 12) | (y & 0xFFF);
	}

	private Result search(int x, int y, int z, Goal goal, int limit) {
		Result r = new Result();
		Node start = new Node(x, y, z), best = start;
		start.total = goal.guess(x, y, z);
		double least = start.total;
		nodes.put(key(x, y, z), start);
		open.add(new Open(start, start.total));
		while (!open.isEmpty() && r.seen < limit) {
			Node n = open.poll().node;
			if (n.closed) continue;
			n.closed = true;
			r.seen++;
			if ((r.seen & 63) == 0) breath.run();
			if (goal.done(n.x, n.y, n.z)) {
				r.complete = true;
				best = n;
				break;
			}
			double h = n.total - n.cost;
			if (h < least - 0.01) {
				least = h;
				best = n;
			}
			moves(n, goal);
		}
		for (Node n = best; n.step != null; n = n.from) r.steps.add(n.step);
		Collections.reverse(r.steps);
		return r;
	}

	private void go(Node from, int x, int y, int z, double cost, List<int[]> dug, int[] put, boolean up, Goal goal) {
		int used = from.used + (put == null ? 0 : 1);
		if (put != null && used > g.spare()) return;
		long k = key(x, y, z);
		Node n = nodes.get(k);
		if (n == null) nodes.put(k, n = new Node(x, y, z));
		else if (n.closed || n.cost <= from.cost + cost) return;
		n.cost = from.cost + cost;
		n.total = n.cost + goal.guess(x, y, z);
		n.from = from;
		n.used = used;
		n.step = new Step(x, y, z, dug, put, up);
		open.add(new Open(n, n.total));
	}

	private boolean passable(int k) {
		return k == Grid.AIR || k == Grid.WATER || k == Grid.CLIMB || k == Grid.DOOR;
	}

	/** Cost of getting this place free, or -1. What has to go is added to the list. */
	private double free(int x, int y, int z, List<int[]> list) {
		int k = g.kind(x, y, z);
		if (k == Grid.DOOR) return 1;
		if (k == Grid.WATER) return 0.6;
		if (passable(k)) return 0;
		if (!dig || k == Grid.DANGER || k == Grid.UNKNOWN) return -1;
		double t = g.dig(x, y, z);
		if (t < 0) return -1;
		list.add(new int[] {x, y, z});
		return 1 + t / 5;
	}

	private boolean floor(int x, int y, int z) {
		int k = g.kind(x, y - 1, z);
		return k == Grid.SOLID || k == Grid.HIGH || k == Grid.CLIMB;
	}

	private boolean carries(int x, int y, int z) {
		return floor(x, y, z) || g.kind(x, y, z) == Grid.WATER || g.kind(x, y, z) == Grid.CLIMB;
	}

	private void moves(Node n, Goal goal) {
		int x = n.x, y = n.y, z = n.z;
		boolean water = g.kind(x, y, z) == Grid.WATER, stands = floor(x, y, z) || n.step != null && n.step.put != null;
		for (int[] d : SIDES) {
			int a = x + d[0], c = z + d[1];
			List<int[]> dug = new ArrayList<>(2);
			double head = free(a, y + 1, c, dug), feet = head < 0 ? -1 : free(a, y, c, dug);
			if (feet >= 0) {
				double cost = 1 + head + feet;
				if (carries(a, y, c)) go(n, a, y, c, cost, dug, null, false, goal);
				else if (danger(a, y, c)) {
					// never walk over an edge with lava or fire below
				} else {
					int down = 1;
					while (down <= 20 && passable(g.kind(a, y - down, c)) && !carries(a, y - down, c)) down++;
					if (down <= 20 && passable(g.kind(a, y - down, c)) && (down <= 3 || g.kind(a, y - down, c) == Grid.WATER) && !danger(a, y - down, c)) go(n, a, y - down, c, cost + down * FALL, dug, null, false, goal);
					if (dig && stands && !water && g.kind(a, y - 1, c) != Grid.UNKNOWN) go(n, a, y, c, cost + PUT, dug, new int[] {a, y - 1, c}, false, goal);
				}
			}
			if ((stands || water) && g.kind(a, y, c) != Grid.HIGH && floor(a, y + 1, c) && g.kind(a, y, c) != Grid.CLIMB) {
				List<int[]> over = new ArrayList<>(3);
				double p = free(x, y + 2, z, over), q = p < 0 ? -1 : free(a, y + 2, c, over), s = q < 0 ? -1 : free(a, y + 1, c, over);
				if (s >= 0) go(n, a, y + 1, c, 2 + p + q + s, over, null, true, goal);
			}
		}
		for (int i = -1; i <= 1; i += 2) for (int j = -1; j <= 1; j += 2) {
			int a = x + i, c = z + j;
			if (open(a, y, c) && open(a, y, z) && open(x, y, c) && carries(a, y, c)) go(n, a, y, c, 1.414 + (water ? 0.9 : 0), List.of(), null, false, goal);
		}
		int here = g.kind(x, y, z), above = g.kind(x, y + 1, z);
		List<int[]> top = new ArrayList<>(1);
		double roof = free(x, y + 2, z, top);
		if (roof >= 0 && (here == Grid.CLIMB || water) && passable(above)) go(n, x, y + 1, z, 1.6 + roof, top, null, true, goal);
		else if (roof >= 0 && dig && stands && !water && (here == Grid.AIR)) go(n, x, y + 1, z, 3 + PUT + roof, top, new int[] {x, y, z}, true, goal);
		int below = g.kind(x, y - 1, z);
		if (below == Grid.CLIMB || below == Grid.WATER) go(n, x, y - 1, z, 1.2, List.of(), null, false, goal);
		else if (dig && below == Grid.SOLID) {
			List<int[]> dug = new ArrayList<>(1);
			double cost = free(x, y - 1, z, dug);
			int deep = 1;
			while (deep < 4 && passable(g.kind(x, y - 1 - deep, z)) && g.kind(x, y - 1 - deep, z) != Grid.WATER) deep++;
			int k = g.kind(x, y - 1 - deep, z);
			if (cost >= 0 && deep <= 3 && (k == Grid.SOLID || k == Grid.WATER)) go(n, x, y - deep, z, 1 + cost + deep * FALL, dug, null, false, goal);
		}
	}

	private boolean open(int x, int y, int z) {
		int a = g.kind(x, y, z), b = g.kind(x, y + 1, z);
		return (a == Grid.AIR || a == Grid.WATER) && (b == Grid.AIR || b == Grid.WATER) && !danger(x, y, z);
	}

	private boolean danger(int x, int y, int z) {
		for (int i = 1; i <= 4; i++) {
			int k = g.kind(x, y - i, z);
			if (k == Grid.DANGER) return true;
			if (!passable(k)) return false;
		}
		return false;
	}
}
