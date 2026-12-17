# Keep Danphe-Native Pro JNI bridges, drivers, and reflection-accessed classes
-keep class org.danphe.nativepro.** { *; }
-keepclassmembers class org.danphe.nativepro.** { *; }
-keep class org.danphe.telecom.** { *; }
-keepclassmembers class org.danphe.telecom.** { *; }
-dontwarn kotlin.**
-dontwarn kotlinx.**
