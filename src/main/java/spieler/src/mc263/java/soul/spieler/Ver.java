package soul.spieler;

import com.mojang.blaze3d.platform.InputConstants;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.item.component.SwingAnimation;

/** The few things that changed from one 26 to the next. This file is for 26.3 and newer. */
final class Ver {
	private Ver() {
	}

	static Screen screen(Minecraft mc) {
		return mc.gui.screen();
	}

	static void screen(Minecraft mc, Screen s) {
		mc.gui.setScreen(s);
	}

	static void swing(LocalPlayer p) {
		p.swing(InteractionHand.MAIN_HAND, SwingAnimation.DEFAULT, false);
	}

	static boolean down(Minecraft mc, int key) {
		return InputConstants.isKeyDown(key);
	}
}
