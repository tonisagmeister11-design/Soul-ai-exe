package soul.spieler.mixin;

import net.minecraft.client.gui.components.ChatComponent;
import net.minecraft.client.multiplayer.chat.GuiMessageTag;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.MessageSignature;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import soul.spieler.Spieler;

@Mixin(ChatComponent.class)
abstract class ChatMixin {
	@Inject(method = "addServerSystemMessage", at = @At("HEAD"))
	private void soul$server(Component text, CallbackInfo ci) {
		Spieler.chat(text.getString());
	}

	@Inject(method = "addPlayerMessage", at = @At("HEAD"))
	private void soul$player(Component text, MessageSignature signature, GuiMessageTag tag, CallbackInfo ci) {
		Spieler.chat(text.getString());
	}
}
