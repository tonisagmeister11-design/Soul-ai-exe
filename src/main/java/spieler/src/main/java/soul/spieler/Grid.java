package soul.spieler;

/** The world as the path search sees it. Knows nothing of Minecraft, so it can be tested on its own. */
public interface Grid {
	int AIR = 0, SOLID = 1, WATER = 2, DANGER = 3, CLIMB = 4, HIGH = 5, DOOR = 6, UNKNOWN = 7;

	/** What is at this place: free, a block to stand on, water, something that hurts, a ladder, a fence, a door, not loaded. */
	int kind(int x, int y, int z);

	/** Ticks to dig the block away, or -1 if it must stay (somebody built it, it cannot be broken, lava or water would come). */
	double dig(int x, int y, int z);

	/** How many blocks may be used for bridges and pillars. */
	int spare();
}
