# The shared module is hand-written Kotlin with no reflection and no
# annotation processing, so nothing in it needs keeping by name. JSON is
# parsed by hand rather than by a serializer, which is precisely why there is
# no `-keep class ... $$serializer` block here — the usual source of
# obfuscation bugs in a release build simply does not exist.

# Coil loads its decoders through the service loader.
-dontwarn coil.**

# Compose's own rules ship with the library; nothing to add.
