# Forge 1.7.10: TileEntity, Inventar, Oberfläche
für: forge
version: 1.7.10 (1.7 bis 1.7.10)
wörter: tileentity inventar container gui oberfläche kiste maschine ofen slot menü truhe behälter fenster strom

```java forge/KistenBlock.java
public class KistenBlock extends BlockContainer {
	@SideOnly(Side.CLIENT) private IIcon oben, seite;
	public KistenBlock() { super(Material.wood); setHardness(2).setBlockName("beispiel.kiste").setCreativeTab(Beispiel.TAB); }

	@Override public TileEntity createNewTileEntity(World w, int meta) { return new KistenTile(); }
	@Override public boolean onBlockActivated(World w, int x, int y, int z, EntityPlayer p, int s, float a, float b, float c) { if (!w.isRemote) p.openGui(Beispiel.instance, 0, w, x, y, z); return true; }
	@Override public void breakBlock(World w, int x, int y, int z, Block b, int meta) {
		TileEntity t = w.getTileEntity(x, y, z);
		if (t instanceof KistenTile) for (ItemStack s : ((KistenTile) t).lager) if (s != null) w.spawnEntityInWorld(new EntityItem(w, x + 0.5, y + 0.5, z + 0.5, s));
		super.breakBlock(w, x, y, z, b, meta);
	}
	/** Verschiedene Bilder je Seite: 0 unten, 1 oben, 2 bis 5 die Seiten. */
	@SideOnly(Side.CLIENT) @Override public void registerBlockIcons(IIconRegister r) { oben = r.registerIcon("beispiel:kiste_oben"); seite = r.registerIcon("beispiel:kiste_seite"); }
	@SideOnly(Side.CLIENT) @Override public IIcon getIcon(int s, int meta) { return s < 2 ? oben : seite; }
}
```

```java forge/KistenTile.java
public class KistenTile extends TileEntity implements IInventory {
	final ItemStack[] lager = new ItemStack[27];

	@Override public int getSizeInventory() { return lager.length; }
	@Override public ItemStack getStackInSlot(int i) { return lager[i]; }
	@Override public ItemStack decrStackSize(int i, int n) {
		if (lager[i] == null) return null;
		ItemStack s = lager[i].splitStack(Math.min(n, lager[i].stackSize));
		if (lager[i].stackSize == 0) lager[i] = null;
		markDirty();
		return s;
	}
	@Override public ItemStack getStackInSlotOnClosing(int i) { ItemStack s = lager[i]; lager[i] = null; return s; }
	@Override public void setInventorySlotContents(int i, ItemStack s) { lager[i] = s; markDirty(); }
	@Override public String getInventoryName() { return "container.beispiel.kiste"; }
	@Override public boolean hasCustomInventoryName() { return false; }
	@Override public int getInventoryStackLimit() { return 64; }
	@Override public boolean isUseableByPlayer(EntityPlayer p) { return worldObj.getTileEntity(xCoord, yCoord, zCoord) == this && p.getDistanceSq(xCoord + 0.5, yCoord + 0.5, zCoord + 0.5) <= 64; }
	@Override public void openInventory() {}
	@Override public void closeInventory() {}
	@Override public boolean isItemValidForSlot(int i, ItemStack s) { return true; }

	@Override public void writeToNBT(NBTTagCompound n) {
		super.writeToNBT(n); NBTTagList l = new NBTTagList();
		for (int i = 0; i < lager.length; i++) if (lager[i] != null) { NBTTagCompound t = new NBTTagCompound(); t.setByte("Slot", (byte) i); lager[i].writeToNBT(t); l.appendTag(t); }
		n.setTag("Items", l);
	}
	@Override public void readFromNBT(NBTTagCompound n) {
		super.readFromNBT(n); NBTTagList l = n.getTagList("Items", 10); // 10 = NBTTagCompound
		for (int i = 0; i < l.tagCount(); i++) { NBTTagCompound t = l.getCompoundTagAt(i); lager[t.getByte("Slot") & 255] = ItemStack.loadItemStackFromNBT(t); }
	}
	// Maschine: updateEntity() überschreiben, läuft jeden Tick auf beiden Seiten, deshalb zuerst if (worldObj.isRemote) return;
}
```

```java forge/Oberflaechen.java
public class Oberflaechen implements IGuiHandler { // ContainerChest und GuiChest des Spiels reichen für eine Kiste
	@Override public Object getServerGuiElement(int id, EntityPlayer p, World w, int x, int y, int z) { TileEntity t = w.getTileEntity(x, y, z); return t instanceof KistenTile ? new ContainerChest(p.inventory, (KistenTile) t) : null; }
	@Override public Object getClientGuiElement(int id, EntityPlayer p, World w, int x, int y, int z) { TileEntity t = w.getTileEntity(x, y, z); return t instanceof KistenTile ? new GuiChest(p.inventory, (KistenTile) t) : null; }
}
```
