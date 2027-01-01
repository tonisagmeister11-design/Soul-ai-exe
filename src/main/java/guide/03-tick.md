# Zeit, Ticks, Redstone und Leistung
für: fabric neoforge
wörter: tick zeit verzögerung warten timer später planen redstone signal strom nachbarn update leistung lag langsam performance tps zufallstick
Fünf Wege, etwas später oder regelmäßig zu tun, vom billigsten zum teuersten:
1. `level.scheduleTick(pos, block, 20)` ruft einmal nach 20 Ticks `Block.tick` auf. Das richtige Mittel für Türen, Knöpfe, Fallen.
2. Zufalls-Tick (`randomTicks()` in den Properties, Methode `randomTick`): im Schnitt alle 68 Sekunden. Für Wachstum und Verfall.
3. Ein Zähler in einer Block-Entity oder einem Wesen (`if (++zeit % 20 == 0)`).
4. Ein Ereignis je Server-Tick mit eigener Warteschlange, für Dinge ohne Ort.
5. Nie: `Thread.sleep`, `java.util.Timer` oder eigene Threads, die die Welt anfassen.

```java beide/Zeitplan.java
/** Dinge, die in einigen Ticks passieren sollen. tick() einmal je Server-Tick aufrufen. */
public class Zeitplan {
	private record Eintrag(long wann, Runnable was) {}
	private static final PriorityQueue<Eintrag> OFFEN = new PriorityQueue<>(Comparator.comparingLong(Eintrag::wann));
	private static long jetzt;

	public static void in(int ticks, Runnable was) { OFFEN.add(new Eintrag(jetzt + ticks, was)); }

	public static void tick() {
		jetzt++;
		while (!OFFEN.isEmpty() && OFFEN.peek().wann() <= jetzt) OFFEN.poll().was().run();
	}

	public static void leeren() { OFFEN.clear(); } // beim Stoppen des Servers, sonst bleibt Altes für die nächste Welt
}
```

**Redstone**: Ein Block gibt Signal, wenn `isSignalSource` wahr ist und `getSignal(state, level, pos, richtung)` 1 bis 15 liefert (`richtung` zeigt vom Nachbarn zum Block). `getDirectSignal` ist das starke Signal durch den Block hindurch. Empfangen: in `neighborChanged` mit `level.hasNeighborSignal(pos)` prüfen. Ändert sich das eigene Signal, `level.updateNeighborsAt(pos, this)` aufrufen. Ein Vergleicher liest `hasAnalogOutputSignal` und `getAnalogOutputSignal`.

```java beide/SensorBlock.java
import net.minecraft.world.level.block.state.properties.BlockStateProperties;

/** Gibt Strom, solange ein Spieler in der Nähe ist. */
public class SensorBlock extends Block {
	public static final BooleanProperty POWERED = BlockStateProperties.POWERED;

	public SensorBlock(Properties props) {
		super(props);
		registerDefaultState(defaultBlockState().setValue(POWERED, false));
	}

	@Override protected void createBlockStateDefinition(StateDefinition.Builder<Block, BlockState> b) { b.add(POWERED); }

	@Override
	protected void onPlace(BlockState state, Level level, BlockPos pos, BlockState old, boolean moved) {
		if (!level.isClientSide()) level.scheduleTick(pos, this, 10);
	}

	@Override
	protected void tick(BlockState state, ServerLevel level, BlockPos pos, RandomSource random) {
		boolean jemandDa = level.hasNearbyAlivePlayer(pos.getX() + 0.5, pos.getY() + 0.5, pos.getZ() + 0.5, 4);
		if (jemandDa != state.getValue(POWERED)) {
			level.setBlock(pos, state.setValue(POWERED, jemandDa), 3);
			level.updateNeighborsAt(pos, this);
		}
		level.scheduleTick(pos, this, 10); // plant sich selbst neu, zweimal je Sekunde
	}

	@Override protected boolean isSignalSource(BlockState state) { return true; }
	@Override protected int getSignal(BlockState state, BlockGetter level, BlockPos pos, Direction dir) { return state.getValue(POWERED) ? 15 : 0; }
}
```

**Leistung**: Suchen über Wesen (`level.getEntitiesOfClass(Typ.class, box)`) klein halten und nicht jeden Tick machen. Viele Blöcke auf einmal setzen: auf Ticks verteilen (einige tausend je Tick). `level.getBlockState` lädt fehlende Chunks nach, vorher `level.isLoaded(pos)` fragen. Mit `BlockPos.MutableBlockPos` in Schleifen entstehen keine Millionen Objekte. Messen mit `/tick query` und dem Spark-Mod.

ältere:
- 1.21.1: `neighborChanged` bekommt die Position des Nachbarn statt einer `Orientation`; `getEntitiesOfClass` wie heute
- 1.20.1: `Block.tick` ist `public`; `/tick` gibt es erst ab 1.20.3
- 1.12.2: `World.scheduleUpdate` und `Block.updateTick`, Redstone mit `Block.getWeakPower` und `Block.getStrongPower`, prüfen mit `World.isBlockPowered`
